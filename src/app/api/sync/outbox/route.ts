/**
 * API endpoint for Electron main process to sync SQLite outbox to MongoDB.
 * This endpoint is called by the main process when SQLite has pending sync events.
 * It provides server context (cookies, headers) which the renderer process doesn't have.
 *
 * POST /api/sync/outbox
 * Body: { events: SyncOutboxEvent[], source: 'electron-main' }
 */
import { NextRequest, NextResponse } from 'next/server';
import { headers } from 'next/headers';
import { getMongoDb } from '@/lib/db/mongodb';
import { getBusinessDateKey } from '@/lib/reports';
import { getNextInvoiceNumber } from '@/app/actions';

export const runtime = 'nodejs';

// Type definitions
interface SyncOutboxEvent {
  event_id: string;
  operation: 'upsert' | 'status_update' | 'settle' | 'update' | 'cancel';
  entity_id: string;
  payload: any;
  retry_count: number;
  last_error?: string;
  created_at: number;
}

interface SyncResult {
  success: boolean;
  processed: number;
  errors: string[];
  dbPersisted: boolean;
  syncedIds: string[];
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { events, source } = body as { events: SyncOutboxEvent[]; source?: string };

    if (!Array.isArray(events) || events.length === 0) {
      return NextResponse.json({ success: true, processed: 0, errors: [], dbPersisted: true, syncedIds: [] });
    }

    const headerList = await headers();
    const outletId = headerList.get('x-outlet-id') || process.env.RESTAURANT_ID || 'shifa-hotel';
    const businessDateKey = getBusinessDateKey();

    const db = await getMongoDb();
    if (!db) {
      return NextResponse.json({ success: false, errors: ['Database not configured'], dbPersisted: false });
    }

    const collection = db.collection('orders');
    const processed: string[] = [];
    const errors: string[] = [];
    let processedCount = 0;

    for (const event of events) {
      try {
        const payload = event.payload;
        const orderId = String(payload.id || payload.orderId || event.entity_id).trim();
        const idempotencyKey = String(payload.idempotencyKey || payload.id || event.event_id).trim();

        // Check for duplicate invoice
        const invoiceNo = payload.invoiceNo;
        if (invoiceNo) {
          const existingByInvoice = await collection.findOne({
            invoiceNo: String(invoiceNo).toUpperCase(),
            businessDateKey
          });
          if (existingByInvoice) {
            // Invoice already exists - skip to avoid duplicate
            processed.push(event.event_id);
            processedCount++;
            continue;
          }
        }

        // Process based on operation type
        if (event.operation === 'upsert') {
          const order = await processUpsert(collection, payload, outletId, businessDateKey);
          if (order) {
            processed.push(event.event_id);
            processedCount++;
          }
        } else if (event.operation === 'status_update') {
          const result = await collection.updateOne(
            { id: orderId, businessDateKey },
            {
              $set: {
                status: payload.status,
                updatedAt: payload.updatedAt || Date.now()
              }
            }
          );
          if (result.modifiedCount > 0 || result.matchedCount > 0) {
            processed.push(event.event_id);
            processedCount++;
          }
        } else if (event.operation === 'settle') {
          const result = await settleOrderInMongo(collection, orderId, payload, outletId, businessDateKey);
          if (result) {
            processed.push(event.event_id);
            processedCount++;
          }
        } else if (event.operation === 'cancel') {
          const result = await collection.updateOne(
            { id: orderId, businessDateKey },
            {
              $set: {
                status: 'Cancelled',
                isSettled: true,
                cancelledAt: payload.updatedAt || Date.now(),
                cancelReason: payload.reason || 'Cancelled by staff',
                updatedAt: payload.updatedAt || Date.now()
              }
            }
          );
          if (result.modifiedCount > 0 || result.matchedCount > 0) {
            processed.push(event.event_id);
            processedCount++;
          }
        } else if (event.operation === 'update') {
          // Update order items/metadata
          const result = await collection.updateOne(
            { id: orderId, businessDateKey },
            {
              $set: {
                items: payload.items,
                status: payload.status,
                subtotal: payload.subtotal,
                totalAmount: payload.totalAmount,
                updatedAt: payload.updatedAt || Date.now()
              }
            }
          );
          if (result.modifiedCount > 0 || result.matchedCount > 0) {
            processed.push(event.event_id);
            processedCount++;
          }
        }
      } catch (err: any) {
        errors.push(`Event ${event.event_id}: ${err.message}`);
        continue;
      }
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
    return NextResponse.json({
      success: false,
      processed: 0,
      errors: [error.message || 'Sync failed'],
      dbPersisted: false,
      syncedIds: [],
    }, { status: 500 });
  }
}

async function processUpsert(
  collection: any,
  payload: any,
  outletId: string,
  businessDateKey: string
): Promise<boolean> {
  const orderId = String(payload.id || payload.orderId).trim();
  const idempotencyKey = String(payload.idempotencyKey || payload.id).trim();
  const items = payload.items || [];

  // Calculate invoice
  let invoiceNo = payload.invoiceNo;
  let isTemporaryOffline = invoiceNo?.startsWith('INV-OFF-');

  if (!invoiceNo || isTemporaryOffline) {
    // Generate new invoice number
    const nextInvoice = await getNextInvoiceNumber();
    invoiceNo = nextInvoice;
  }

  // Check for duplicate
  const existingInvoice = await collection.findOne({
    invoiceNo: String(invoiceNo).toUpperCase(),
    businessDateKey
  });

  const existingOrder = await collection.findOne({
    $or: [
      { id: orderId },
      { idempotencyKey },
      { idempotencyKeys: { $in: [idempotencyKey] } }
    ],
    businessDateKey
  });

  if (existingOrder && String(existingOrder.invoiceNo || '').toUpperCase() < String(invoiceNo || '').toUpperCase()) {
    // Existing invoice is numerically lower - use it instead
    invoiceNo = existingOrder.invoiceNo;
  }

  const order = {
    id: orderId,
    idempotencyKey,
    idempotencyKeys: [idempotencyKey],
    invoiceNo: String(invoiceNo).toUpperCase(),
    tableNumber: payload.tableNumber,
    seatNumber: payload.seatNumber,
    orderType: payload.orderType || 'Dine-In',
    status: payload.status || 'Preparing',
    source: payload.source || 'sqlite',
    businessDateKey,
    outletId,
    subtotal: payload.subtotal || 0,
    discountAmount: payload.discountAmount || 0,
    taxAmount: payload.taxAmount || 0,
    packingCharge: payload.packingCharge || 0,
    roundOff: payload.roundOff || 0,
    totalAmount: payload.totalAmount || 0,
    paymentMode: payload.paymentMode || 'Cash',
    isSettled: payload.isSettled || false,
    items: items.slice(0, 100).map((item: any) => ({
      id: item.id,
      lineId: item.lineId,
      name: String(item.name || 'Item').slice(0, 100),
      price: Math.max(0, Number(item.price) || 0),
      quantity: Math.max(1, Math.min(99, Math.floor(Number(item.quantity) || 1))),
      dietary: item.dietary ? String(item.dietary).slice(0, 30) : undefined,
      notes: item.notes ? String(item.notes).slice(0, 200) : undefined,
    })),
    customerName: payload.customerName,
    waiterName: payload.waiterName,
    createdAt: payload.createdAt || Date.now(),
    updatedAt: payload.updatedAt || Date.now(),
    syncedAt: Date.now(),
    isOfflineSync: true,
  };

  const result = await collection.updateOne(
    {
      $or: [
        { id: orderId },
        { idempotencyKey },
        { idempotencyKeys: { $in: [idempotencyKey] } }
      ],
      businessDateKey
    },
    { $set: order },
    { upsert: true }
  );

  return result.upsertedCount > 0 || result.modifiedCount > 0;
}

async function settleOrderInMongo(
  collection: any,
  orderId: string,
  payload: any,
  outletId: string,
  businessDateKey: string
): Promise<boolean> {
  const settlement = {
    settledAt: payload.settledAt || Date.now(),
    paymentMode: payload.paymentMode || 'Cash',
    status: 'Completed',
    isSettled: true,
    splitPayment: payload.splitPayment,
    updatedAt: payload.settledAt || Date.now(),
  };

  const result = await collection.updateOne(
    { id: orderId, businessDateKey },
    { $set: settlement },
    { upsert: false }
  );

  return result.modifiedCount > 0;
}