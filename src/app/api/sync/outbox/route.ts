/**
 * API endpoint for Electron main process to sync SQLite outbox to MongoDB.
 * Uses the canonical `orders_active` collection and preserves SQLite-allocated
 * invoice numbers (updating MongoDB counters monotonically via $max to prevent skipping).
 *
 * POST /api/sync/outbox
 * Body: { events: SyncOutboxEvent[], source: 'electron-main' }
 */
import { NextRequest, NextResponse } from 'next/server';
import { headers } from 'next/headers';
import { getMongoDb } from '@/lib/db/mongodb';
import { getBusinessDateKey } from '@/lib/reports';
import { getNextInvoiceNumber } from '@/app/actions';
import { verifySessionToken } from '@/lib/session';

export const runtime = 'nodejs';

interface SyncOutboxEvent {
  event_id: string;
  operation: 'upsert' | 'status_update' | 'settle' | 'update' | 'cancel';
  entity_id: string;
  payload: any;
  retry_count: number;
  last_error?: string;
  created_at: number;
}

function parsePosInvoiceSeq(invoiceNo: string, businessDateKey: string): number {
  const s = String(invoiceNo || '').trim().toUpperCase();
  const compact = s.match(/^[A-Z0-9]{2,3}(\d{6})-(\d+)$/);
  if (compact) {
    const fullDate = `20${compact[1].slice(0, 2)}-${compact[1].slice(2, 4)}-${compact[1].slice(4, 6)}`;
    if (fullDate !== businessDateKey) return 0;
    return parseInt(compact[2], 10) || 0;
  }
  const match = s.match(/^POS-(\d{4}-\d{2}-\d{2})-(\d+)$/);
  if (match) {
    if (match[1] !== businessDateKey) return 0;
    return parseInt(match[2], 10) || 0;
  }
  const slash = s.match(/^(\d{2})\/(\d{2})\/(\d{2})\/(\d+)$/);
  if (slash) {
    const fullDate = `20${slash[1]}-${slash[2]}-${slash[3]}`;
    if (fullDate !== businessDateKey) return 0;
    return parseInt(slash[4], 10) || 0;
  }
  return 0;
}

async function advanceMongoInvoiceCounter(db: any, outletId: string, businessDateKey: string, invoiceNo: string): Promise<void> {
  const seq = parsePosInvoiceSeq(invoiceNo, businessDateKey);
  if (seq <= 0) return;
  try {
    await db.collection('counters').updateOne(
      { outletId, name: `invoice_sequence_${businessDateKey}` },
      { $max: { seq } },
      { upsert: true },
    );
  } catch {
    // Non-fatal counter alignment warning
  }
}

export async function POST(req: NextRequest) {
  try {
    const isAdmin = await verifySessionToken(req.cookies.get('admin_session')?.value);
    const syncSecret = req.headers.get('x-flowpos-sync-secret');
    const isValidSecret = Boolean(
      process.env.FLOWPOS_SYNC_SECRET && syncSecret && syncSecret === process.env.FLOWPOS_SYNC_SECRET,
    );
    const isLocalDesktop = Boolean(
      process.env.FLOWPOS_DESKTOP === '1' &&
      (req.nextUrl.hostname === '127.0.0.1' || req.nextUrl.hostname === 'localhost'),
    );
    if (!isAdmin && !isValidSecret && !isLocalDesktop) {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }

    const body = await req.json();
    const { events } = body as { events: SyncOutboxEvent[]; source?: string };

    if (!Array.isArray(events) || events.length === 0) {
      return NextResponse.json({ success: true, processed: 0, errors: [], dbPersisted: true, syncedIds: [] });
    }

    const headerList = await headers();
    const configuredOutlet = process.env.RESTAURANT_ID || 'shifa-hotel';
    const requestedOutlet = headerList.get('x-outlet-id');
    // Prevent cross-outlet IDOR: only allow configured outlet (unless explicitly matching)
    const outletId = !requestedOutlet || requestedOutlet === 'desktop-pos' || requestedOutlet === configuredOutlet
      ? configuredOutlet
      : configuredOutlet;
    const defaultBusinessDateKey = getBusinessDateKey();

    const db = await getMongoDb();
    if (!db) {
      return NextResponse.json({ success: false, errors: ['Database not configured'], dbPersisted: false, syncedIds: [] });
    }

    const collection = db.collection('orders_active');
    const processed: string[] = [];
    const errors: string[] = [];
    let processedCount = 0;

    for (const event of events) {
      try {
        const payload = event.payload || {};
        const orderId = String(payload.id || payload.orderId || event.entity_id).trim();
        const eventDateKey = String(payload.businessDateKey || defaultBusinessDateKey);

        if (event.operation === 'upsert') {
          const ok = await processUpsert(db, collection, payload, outletId, eventDateKey);
          if (ok) {
            processed.push(event.event_id);
            processedCount += 1;
          }
        } else if (event.operation === 'status_update') {
          await collection.updateOne(
            { outletId, id: orderId },
            {
              $set: {
                status: payload.status,
                ...(payload.reason ? { cancelReason: payload.reason } : {}),
                updatedAt: payload.updatedAt || Date.now(),
              },
            },
          );
          processed.push(event.event_id);
          processedCount += 1;
        } else if (event.operation === 'settle') {
          await settleOrderInMongo(db, collection, orderId, payload, outletId, eventDateKey);
          processed.push(event.event_id);
          processedCount += 1;
        } else if (event.operation === 'cancel') {
          await collection.updateOne(
            { outletId, id: orderId },
            {
              $set: {
                status: 'Cancelled',
                isSettled: true,
                cancelledAt: payload.cancelledAt || payload.updatedAt || Date.now(),
                cancelReason: payload.reason || 'Cancelled by staff',
                updatedAt: payload.cancelledAt || payload.updatedAt || Date.now(),
              },
            },
          );
          processed.push(event.event_id);
          processedCount += 1;
        } else if (event.operation === 'update') {
          const updatedData = payload.updatedData || payload;
          const setDoc: Record<string, any> = {
            updatedAt: payload.updatedAt || Date.now(),
          };
          if (Array.isArray(updatedData.items)) setDoc.items = updatedData.items.slice(0, 100);
          if (updatedData.status) setDoc.status = updatedData.status;
          if (typeof updatedData.subtotal === 'number') setDoc.subtotal = updatedData.subtotal;
          if (typeof updatedData.discountAmount === 'number') setDoc.discountAmount = updatedData.discountAmount;
          if (typeof updatedData.packingCharge === 'number') setDoc.packingCharge = updatedData.packingCharge;
          if (typeof updatedData.taxAmount === 'number') setDoc.taxAmount = updatedData.taxAmount;
          if (typeof updatedData.roundOff === 'number') setDoc.roundOff = updatedData.roundOff;
          if (typeof updatedData.totalAmount === 'number') setDoc.totalAmount = updatedData.totalAmount;
          if (updatedData.waiterName) setDoc.waiterName = updatedData.waiterName;
          if (updatedData.customerName) setDoc.customerName = updatedData.customerName;
          if (updatedData.seatNumber) setDoc.seatNumber = updatedData.seatNumber;

          await collection.updateOne(
            { outletId, id: orderId },
            { $set: setDoc },
          );
          processed.push(event.event_id);
          processedCount += 1;
        }
      } catch (err: any) {
        errors.push(`Event ${event.event_id}: ${err.message}`);
      }
    }

    // Touch orders_last_updated so other connected clients pull changes
    if (processedCount > 0) {
      const ts = Date.now();
      await db.collection('counters').updateOne(
        { outletId, name: 'orders_last_updated' },
        { $set: { timestamp: ts, updatedAt: new Date(ts) } },
        { upsert: true },
      ).catch(() => {});
    }

    return NextResponse.json({
      success: errors.length === 0,
      processed: processedCount,
      errors,
      dbPersisted: true,
      syncedIds: processed,
    });
  } catch (error: any) {
    console.error('Sync outbox API error:', error);
    return NextResponse.json(
      {
        success: false,
        processed: 0,
        errors: [error.message || 'Sync failed'],
        dbPersisted: false,
        syncedIds: [],
      },
      { status: 500 },
    );
  }
}

async function processUpsert(
  db: any,
  collection: any,
  payload: any,
  outletId: string,
  businessDateKey: string,
): Promise<boolean> {
  const orderId = String(payload.id || payload.orderId).trim();
  const idempotencyKey = String(payload.idempotencyKey || orderId).trim();
  const items = Array.isArray(payload.items) ? payload.items : [];

  const existingOrder = await collection.findOne({
    outletId,
    $or: [
      { id: orderId },
      { idempotencyKey },
      { idempotencyKeys: { $in: [idempotencyKey] } },
    ],
  });

  // Preserve SQLite-assigned invoice number (never skip or replace a real POS invoice)
  let invoiceNo = String(payload.invoiceNo || '').trim().toUpperCase();
  const isTempInvoice = !invoiceNo || invoiceNo.startsWith('INV-OFF-');
  if (isTempInvoice && existingOrder?.invoiceNo && !String(existingOrder.invoiceNo).startsWith('INV-OFF-')) {
    invoiceNo = String(existingOrder.invoiceNo).toUpperCase();
  } else if (isTempInvoice) {
    invoiceNo = (await getNextInvoiceNumber()).toUpperCase();
  }

  // Keep MongoDB sequence counter aligned monotonically without blind increments
  await advanceMongoInvoiceCounter(db, outletId, businessDateKey, invoiceNo);

  const seatNumber = payload.seatNumber
    || (/^TT\d+$/i.test(String(payload.customerName || '')) ? String(payload.customerName).toUpperCase() : undefined);

  // Safety guard: never overwrite an existing settled MongoDB order with stale/unsettled or empty-items payload
  if (existingOrder) {
    const existingSettled = Boolean(existingOrder.isSettled);
    const incomingSettled = Boolean(payload.isSettled);
    const existingUpdatedAt = Number(existingOrder.updatedAt || 0);
    const incomingUpdatedAt = Number(payload.updatedAt || 0);
    if (existingSettled && !incomingSettled) {
      return true; // Preserve settled MongoDB backup
    }
    if (existingUpdatedAt > 0 && incomingUpdatedAt > 0 && incomingUpdatedAt < existingUpdatedAt && !incomingSettled) {
      return true; // Preserve newer MongoDB record
    }
  }

  const sanitizedIncomingItems = items.slice(0, 100).map((item: any) => ({
    id: item.id,
    lineId: item.lineId,
    name: String(item.name || 'Item').slice(0, 100),
    price: Math.max(0, Number(item.price) || 0),
    quantity: Math.max(1, Math.min(99, Math.floor(Number(item.quantity) || 1))),
    kitchen: item.kitchen ? String(item.kitchen).slice(0, 30) : undefined,
    dietary: item.dietary ? String(item.dietary).slice(0, 30) : undefined,
    notes: item.notes ? String(item.notes).slice(0, 200) : undefined,
    isVoided: Boolean(item.isVoided),
  }));
  const finalItems = sanitizedIncomingItems.length > 0
    ? sanitizedIncomingItems
    : (Array.isArray(existingOrder?.items) ? existingOrder.items : []);

  const orderDoc = {
    id: orderId,
    idempotencyKey,
    idempotencyKeys: [idempotencyKey],
    invoiceNo,
    tableNumber: payload.tableNumber,
    seatNumber,
    orderType: payload.orderType || 'Dine-In',
    status: payload.status || 'Preparing',
    source: payload.source || 'pos-sqlite',
    isCustomerOrder: Boolean(payload.isCustomerOrder || payload.source === 'customer' || payload.source === 'online' || payload.source === 'qr-online'),
    isPosOrder: Boolean(payload.isPosOrder || payload.source === 'pos' || payload.source === 'pos-sqlite'),
    deviceId: payload.deviceId || undefined,
    trackingToken: payload.trackingToken || undefined,
    cancelReason: payload.cancelReason || undefined,
    kotBatches: Array.isArray(payload.kotBatches) ? payload.kotBatches : undefined,
    businessDateKey,
    outletId,
    subtotal: Number(payload.subtotal) || 0,
    discountAmount: Number(payload.discountAmount) || 0,
    taxAmount: Number(payload.taxAmount) || 0,
    packingCharge: Number(payload.packingCharge) || 0,
    roundOff: Number(payload.roundOff) || 0,
    totalAmount: Number(payload.totalAmount) || 0,
    paymentMode: payload.paymentMode || 'Pending',
    splitPayment: payload.splitPayment || undefined,
    isSettled: Boolean(payload.isSettled),
    tokenNumber: payload.tokenNumber || undefined,
    items: finalItems,
    customerName: payload.customerName || seatNumber || undefined,
    customerPhone: payload.customerPhone || undefined,
    waiterName: payload.waiterName || undefined,
    createdAt: payload.createdAt || Date.now(),
    updatedAt: payload.updatedAt || Date.now(),
    settledAt: payload.settledAt || undefined,
    cancelledAt: payload.cancelledAt || undefined,
    syncedAt: Date.now(),
  };

  await collection.updateOne(
    { outletId, id: orderId },
    { $set: orderDoc },
    { upsert: true },
  );

  return true;
}

async function settleOrderInMongo(
  db: any,
  collection: any,
  orderId: string,
  payload: any,
  outletId: string,
  businessDateKey: string,
): Promise<boolean> {
  const settlement: Record<string, any> = {
    settledAt: payload.settledAt || Date.now(),
    paymentMode: payload.paymentMode || 'Cash',
    status: 'Completed',
    isSettled: true,
    updatedAt: payload.settledAt || Date.now(),
  };
  if (payload.splitPayment) settlement.splitPayment = payload.splitPayment;
  if (payload.invoiceNo) {
    settlement.invoiceNo = String(payload.invoiceNo).toUpperCase();
    await advanceMongoInvoiceCounter(db, outletId, businessDateKey, settlement.invoiceNo);
  }
  const updatedData = payload.updatedData;
  if (updatedData) {
    if (Array.isArray(updatedData.items) && updatedData.items.length > 0) settlement.items = updatedData.items.slice(0, 100);
    if (typeof updatedData.subtotal === 'number') settlement.subtotal = updatedData.subtotal;
    if (typeof updatedData.discountAmount === 'number') settlement.discountAmount = updatedData.discountAmount;
    if (typeof updatedData.taxAmount === 'number') settlement.taxAmount = updatedData.taxAmount;
    if (typeof updatedData.packingCharge === 'number') settlement.packingCharge = updatedData.packingCharge;
    if (typeof updatedData.roundOff === 'number') settlement.roundOff = updatedData.roundOff;
    if (typeof updatedData.totalAmount === 'number') settlement.totalAmount = updatedData.totalAmount;
  }

  const setOnInsert: Record<string, any> = {
    id: orderId,
    outletId,
    businessDateKey,
    createdAt: payload.createdAt || settlement.settledAt,
    orderType: payload.orderType || 'Dine-In',
    tableNumber: payload.tableNumber || 'POS',
    source: payload.source || 'pos-sqlite',
    items: Array.isArray(updatedData?.items) ? updatedData.items.slice(0, 100) : [],
  };

  await collection.updateOne(
    { outletId, id: orderId },
    { $set: settlement, $setOnInsert: setOnInsert },
    { upsert: true },
  );
  return true;
}
