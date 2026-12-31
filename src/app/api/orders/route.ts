import { NextRequest, NextResponse } from 'next/server';
import { randomUUID } from 'crypto';
import { placeOrderCore, getSettings } from '@/app/actions';
import { checkRateLimit, getClientIp } from '@/lib/rateLimit';
import { verifySessionToken } from '@/lib/session';
import { isMongoConfigured, getMongoDb } from '@/lib/db/mongodb';
import { isQrCapacityAvailable, isQrReady, type QrReadinessRecord } from '@/lib/qr/readiness';
import { verifyTableQrToken } from '@/lib/qr/tableToken';
import { isServerSqliteAvailable, resolveSqliteDbPath } from '@/lib/serverSqlite';
import fs from 'fs';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const clientIp = getClientIp(req);

    // 1. Protection against oversized payloads (DoS mitigation)
    const contentLength = req.headers.get('content-length');
    if (contentLength && parseInt(contentLength, 10) > 256 * 1024) {
      return NextResponse.json(
        { success: false, error: 'Payload too large. Maximum request size is 256KB.' },
        { status: 413 }
      );
    }

    let body: any;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json(
        { success: false, error: 'Malformed JSON payload' },
        { status: 400 }
      );
    }

    const { orderData, idempotencyKey } = body || {};

    if (!orderData || typeof orderData !== 'object') {
      return NextResponse.json(
        { success: false, error: 'Order details are required' },
        { status: 400 }
      );
    }

    const isAdmin = await verifySessionToken(req.cookies.get('admin_session')?.value);
    let qrCapacityDb: any = null;
    let qrOutletId = '';
    if (!isAdmin) {
      const settings = await getSettings();
      if (settings?.acceptOrders === false) {
        return NextResponse.json(
          { success: false, error: 'Digital ordering is currently paused by the restaurant. Please contact staff.' },
          { status: 403 },
        );
      }

      const hasLocalSqlite = (() => {
        if (process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME) return false;
        const localPath = resolveSqliteDbPath();
        return Boolean(localPath && fs.existsSync(localPath) && isServerSqliteAvailable(localPath));
      })();

      const hasRedis = Boolean(process.env.REDIS_URL);
      if (!isMongoConfigured()) {
        if (!hasLocalSqlite && !hasRedis) {
          return NextResponse.json(
            { success: false, error: 'Customer QR ordering is unavailable because order storage is unavailable.' },
            { status: 503 },
          );
        }
      } else {
        const outletId = process.env.RESTAURANT_ID || 'shifa-hotel';
        const db = await getMongoDb();
        if (!db) {
          if (!hasLocalSqlite && !hasRedis) {
            return NextResponse.json(
              { success: false, error: 'Customer QR ordering is unavailable because cloud order storage is unavailable.' },
              { status: 503 },
            );
          }
        } else {
          qrCapacityDb = db;
          qrOutletId = outletId;
          const readiness = await db.collection<QrReadinessRecord & { outletId: string }>(
            '_qr_readiness',
          ).findOne({ outletId });
          const heartbeatEnforced = Boolean(process.env.FLOWPOS_HEARTBEAT_SECRET);
          const explicitlyPaused = Boolean(
            readiness && (!readiness.posReady || !readiness.sqliteHealthy || !readiness.qrReceiverHealthy)
          );
          if (explicitlyPaused || (heartbeatEnforced && (!readiness || !isQrReady({
            posReady: readiness.posReady,
            sqliteHealthy: readiness.sqliteHealthy,
            qrReceiverHealthy: readiness.qrReceiverHealthy,
            relevantPrinterHealthy: readiness.relevantPrinterHealthy,
            updatedAt: readiness.updatedAt,
          })))) {
            return NextResponse.json(
              { success: false, error: 'Customer QR ordering is paused. Please contact restaurant staff.' },
              { status: 503 },
            );
          }
        }
      }
    }
    const headerDeviceId = req.headers.get('x-device-id');
    const cookieDeviceId = req.cookies.get('shifa_customer_device_id')?.value;
    // Security: Prioritize server-verified cookie for non-admins to prevent device ID tampering
    const rawDeviceId = (!isAdmin && cookieDeviceId)
      ? cookieDeviceId
      : (orderData.deviceId || headerDeviceId || cookieDeviceId || '');
    const deviceId = String(rawDeviceId).trim();

    // 2. Rate limiting for non-admin customer orders:
    // Max 10 order submissions per 60 seconds per IP/device (blocks bot attacks & accidental multi-clicks)
    if (!isAdmin) {
      const ipLimit = checkRateLimit(`order_create_ip:${clientIp}`, 30, 60);
      if (!ipLimit.success) {
        return NextResponse.json(
          { success: false, error: 'Too many order requests from this network. Please try again shortly.', retryAfter: ipLimit.resetSeconds },
          { status: 429, headers: { 'Retry-After': String(ipLimit.resetSeconds) } },
        );
      }
      const rateLimitKey = `order_create:${deviceId || clientIp}`;
      const rl = checkRateLimit(rateLimitKey, 10, 60);

      if (!rl.success) {
        return NextResponse.json(
          {
            success: false,
            error: `Too many order requests. Please wait ${rl.resetSeconds} seconds before placing another order.`,
            retryAfter: rl.resetSeconds,
          },
          {
            status: 429,
            headers: {
              'Retry-After': String(rl.resetSeconds),
              'X-RateLimit-Limit': String(rl.limit),
              'X-RateLimit-Remaining': '0',
              'X-RateLimit-Reset': String(rl.resetSeconds),
            },
          }
        );
      }
    }

    // 3. Strict payload sanitization & validation
    if (!Array.isArray(orderData.items) || orderData.items.length === 0) {
      return NextResponse.json(
        { success: false, error: 'Order cart is empty. Please select at least one item.' },
        { status: 400 }
      );
    }

    if (orderData.items.length > 50) {
      return NextResponse.json(
        { success: false, error: 'Order exceeds maximum limit of 50 distinct items.' },
        { status: 400 }
      );
    }

    // Validate item quantities and prices to prevent price manipulation
    for (const item of orderData.items) {
      const price = Number(item.price);
      const qty = Number(item.quantity);
      if (isNaN(price) || price < 0 || !Number.isFinite(price)) {
        return NextResponse.json(
          { success: false, error: `Invalid price for item: ${item.name || 'item'}` },
          { status: 400 }
        );
      }
      if (isNaN(qty) || qty <= 0 || qty > 99 || !Number.isInteger(qty)) {
        return NextResponse.json(
          { success: false, error: `Invalid quantity for item: ${item.name || 'item'}. Must be between 1 and 99.` },
          { status: 400 }
        );
      }
    }

    // Sanitize table and customer fields against XSS/injections
    if (orderData.tableNumber) {
      orderData.tableNumber = String(orderData.tableNumber).slice(0, 50).replace(/[<>'"]/g, '').trim();
    }
    if (!isAdmin && String(orderData.orderType || '').trim() !== 'Takeaway') {
      const tableMatch = String(orderData.tableNumber || '').match(/(\d+)/);
      if (!tableMatch || typeof orderData.qrToken !== 'string'
        || !verifyTableQrToken(tableMatch[1], orderData.qrToken)) {
        return NextResponse.json(
          { success: false, error: 'Invalid or tampered table QR token.' },
          { status: 403 },
        );
      }
    }

    // Security: Mandatory & strictly sanitized customer name for table QR / public orders
    const rawCustomerName = String(orderData.customerName || '').replace(/[^a-zA-Z0-9\s.'-]/g, '').slice(0, 30).trim();
    if (!isAdmin) {
      if (!rawCustomerName || rawCustomerName.length < 2) {
        return NextResponse.json(
          {
            success: false,
            error: 'Customer name is required (minimum 2 characters, letters and numbers only) so staff can identify your table and bill.',
          },
          { status: 400 }
        );
      }
      orderData.customerName = rawCustomerName;
    } else {
      orderData.customerName = rawCustomerName || 'Guest';
    }

    let result: Awaited<ReturnType<typeof placeOrderCore>>;
    if (!isAdmin && qrCapacityDb && qrOutletId) {
      const pendingCount = await qrCapacityDb.collection('orders_active').countDocuments({
        outletId: qrOutletId,
        status: { $in: ['New', 'Preparing', 'Ready'] },
      });
      await qrCapacityDb.collection('_qr_capacity').updateOne(
        { outletId: qrOutletId },
        {
          $setOnInsert: {
            outletId: qrOutletId,
            pendingReservations: 0,
            reservations: [],
            updatedAt: Date.now(),
          },
        },
        { upsert: true },
      );
      const now = Date.now();
      await qrCapacityDb.collection('_qr_capacity').updateOne(
        { outletId: qrOutletId },
        [
          {
            $set: {
              reservations: {
                $filter: {
                  input: { $ifNull: ['$reservations', []] },
                  as: 'reservation',
                  cond: { $gt: ['$$reservation.expiresAt', now] },
                },
              },
            },
          },
          { $set: { pendingReservations: { $size: '$reservations' }, updatedAt: now } },
        ],
      );
      const reservationId = randomUUID();
      const reservation = await qrCapacityDb.collection('_qr_capacity').findOneAndUpdate(
        { outletId: qrOutletId, pendingReservations: { $lt: Math.max(0, 100 - pendingCount) } },
        ({
          $push: { reservations: { id: reservationId, expiresAt: now + 30000 } },
          $inc: { pendingReservations: 1 },
          $set: { updatedAt: now },
        } as any),
        { upsert: false, returnDocument: 'after' },
      );
      if (!reservation) {
        return NextResponse.json(
          { success: false, error: 'The restaurant is currently busy. Please contact restaurant staff.' },
          { status: 503 },
        );
      }
      try {
        result = await placeOrderCore(orderData, idempotencyKey, false, deviceId);
      } finally {
        await qrCapacityDb.collection('_qr_capacity').updateOne(
          { outletId: qrOutletId },
          ({
            $pull: { reservations: { id: reservationId } },
            $inc: { pendingReservations: -1 },
            $set: { updatedAt: Date.now() },
          } as any),
        );
      }
    } else if (!isAdmin) {
      result = await placeOrderCore(orderData, idempotencyKey, false, deviceId);
    } else {
      result = await placeOrderCore(orderData, idempotencyKey, true, deviceId);
    }

    if (!result.success) {
      return NextResponse.json({ ...result, dbPersisted: false }, { status: 400 });
    }

    if ((result as any).dbPersisted === false) {
      return NextResponse.json(
        {
          success: false,
          dbPersisted: false,
          retryable: true,
          error: 'Order could not be confirmed by database. Please retry.',
        },
        { status: 503 }
      );
    }

    const res = NextResponse.json(
      { ...result, dbPersisted: true },
      {
        status: 200,
        headers: {
          'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
          'Pragma': 'no-cache',
          'Expires': '0',
          'X-Content-Type-Options': 'nosniff',
        },
      }
    );

    // Ensure device token cookie is persisted for seamless same-device verification
    if (deviceId && !cookieDeviceId) {
      res.cookies.set('shifa_customer_device_id', deviceId, {
        path: '/',
        maxAge: 365 * 24 * 60 * 60,
        sameSite: 'lax',
      });
    }

    return res;
  } catch (err: any) {
    console.error('API /api/orders error:', err);
    const msg = String(err?.message || 'Failed to place order');
    const isDbUnavailable =
      msg.includes('[MongoDB]') ||
      msg.includes('[Database]') ||
      msg.toLowerCase().includes('database') ||
      msg.toLowerCase().includes('timeout');
    return NextResponse.json(
      {
        success: false,
        dbPersisted: false,
        retryable: isDbUnavailable,
        error: isDbUnavailable
          ? 'Kitchen database is temporarily unreachable. Your order is safely preserved locally and can be retried.'
          : msg,
      },
      { status: isDbUnavailable ? 503 : 500 }
    );
  }
}
