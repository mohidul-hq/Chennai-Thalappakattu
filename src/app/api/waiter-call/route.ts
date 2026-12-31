import { NextRequest, NextResponse } from 'next/server';
import { getOrderStatus } from '@/app/actions';
import { checkRateLimit, getClientIp } from '@/lib/rateLimit';
import {
  acquireTableCooldown,
  isPosOnline,
  normalizeTableKey,
  saveWaiterCall,
  WAITER_CALL_EXPIRY_MS,
  type WaiterCallRecord,
} from '@/lib/waiterCall/waiterCallStore';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const clientIp = getClientIp(req);
    const ipRl = checkRateLimit(`waiter_call_ip:${clientIp}`, 20, 60);
    if (!ipRl.success) {
      return NextResponse.json(
        { success: false, error: 'Too many requests. Please wait a moment.' },
        { status: 429, headers: { 'Retry-After': String(ipRl.resetSeconds) } },
      );
    }

    let body: any;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json({ success: false, error: 'Invalid JSON payload' }, { status: 400 });
    }

    const requestId = String(body?.requestId || '').trim().slice(0, 80);
    const orderId = String(body?.orderId || '').trim().slice(0, 80);
    const trackingToken = String(body?.trackingToken || body?.session || '').trim().slice(0, 120);
    const rawTable = String(body?.table || '').trim().slice(0, 50);
    const subTable = body?.subTable ? String(body.subTable).trim().slice(0, 50) : undefined;
    const timestamp = Number(body?.timestamp) || Date.now();
    const outletId = String(process.env.RESTAURANT_ID || 'shifa-hotel').trim();

    if (!requestId || !orderId || !trackingToken || !rawTable) {
      return NextResponse.json(
        { success: false, error: 'Missing required waiter call details (requestId, orderId, session, table).' },
        { status: 400 },
      );
    }

    // Validate restaurant, active session, and dine-in table
    const orderRes = await getOrderStatus(orderId, trackingToken);
    if (!orderRes?.success || !orderRes.order) {
      return NextResponse.json(
        { success: false, error: 'Order session could not be verified.' },
        { status: 403 },
      );
    }

    const ord = orderRes.order;
    const normStatus = String(ord.status || '').toLowerCase().trim();
    if (normStatus === 'cancelled' || normStatus === 'canceled' || normStatus === 'completed' || ord.isSettled) {
      return NextResponse.json(
        { success: false, error: 'Call Waiter is only available for active dine-in orders.' },
        { status: 400 },
      );
    }

    const orderTableNorm = normalizeTableKey(ord.tableNumber || '');
    const reqTableNorm = normalizeTableKey(rawTable);
    if (
      String(ord.orderType || '').toLowerCase() === 'takeaway' ||
      String(ord.tableNumber || '').toLowerCase().includes('takeaway') ||
      !orderTableNorm ||
      orderTableNorm !== reqTableNorm
    ) {
      return NextResponse.json(
        { success: false, error: 'Call Waiter is only available for valid dine-in tables.' },
        { status: 400 },
      );
    }

    // Enforce atomic table-wise 30s cooldown in Redis (shared across all devices/tabs)
    const cooldown = await acquireTableCooldown(outletId, orderTableNorm, requestId);
    if (!cooldown.allowed) {
      return NextResponse.json(
        {
          success: false,
          error: `Waiter was already called for Table ${ord.tableNumber}. Please wait ${cooldown.retryAfterSeconds}s.`,
          cooldownSeconds: cooldown.retryAfterSeconds,
        },
        { status: 429, headers: { 'Retry-After': String(cooldown.retryAfterSeconds) } },
      );
    }

    const posOnline = await isPosOnline(outletId);
    const now = Date.now();
    const record: WaiterCallRecord = {
      requestId,
      outletId,
      table: String(ord.tableNumber || rawTable),
      normalizedTable: orderTableNorm,
      subTable: subTable || (ord.customerName && /^TT\d+$/i.test(ord.customerName) ? ord.customerName : undefined),
      orderId: ord.id,
      sessionId: trackingToken,
      timestamp,
      createdAt: now,
      expiresAt: now + WAITER_CALL_EXPIRY_MS,
      status: posOnline ? 'pending' : 'unavailable',
    };

    await saveWaiterCall(record);

    return NextResponse.json(
      {
        success: true,
        requestId: record.requestId,
        status: record.status,
        cooldownSeconds: 30,
        expiresAt: record.expiresAt,
      },
      { status: 200, headers: { 'Cache-Control': 'no-store' } },
    );
  } catch (err: any) {
    console.error('Waiter call POST error:', err);
    return NextResponse.json(
      { success: false, error: err?.message || 'Failed to send waiter call' },
      { status: 500 },
    );
  }
}
