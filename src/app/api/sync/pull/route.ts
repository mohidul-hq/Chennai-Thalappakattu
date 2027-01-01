/**
 * Pull-sync API endpoint for Electron Desktop POS.
 *
 * Online / Customer QR orders arrive at the server (MongoDB) first via /api/orders.
 * Desktop POS polls this endpoint in the background to pull new/updated orders
 * (and catalog updates when requested) directly into local SQLite.
 *
 * GET /api/sync/pull?since=<timestamp>&includeCatalog=1
 */
import { NextRequest, NextResponse } from 'next/server';
import { getMongoDb, isMongoConfigured } from '@/lib/db/mongodb';
import { getMongoCategories, getMongoItems, getMongoSettings } from '@/lib/db/repository';
import { verifySessionToken } from '@/lib/session';
import { listPendingWaiterCalls, touchPosPresence } from '@/lib/waiterCall/waiterCallStore';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const isAdmin = await verifySessionToken(req.cookies.get('admin_session')?.value);
    const syncSecret = req.headers.get('x-flowpos-sync-secret');
    const isValidSecret = Boolean(
      process.env.FLOWPOS_SYNC_SECRET && syncSecret && syncSecret === process.env.FLOWPOS_SYNC_SECRET,
    );
    if (!isAdmin && !isValidSecret) {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }

    if (!isMongoConfigured()) {
      return NextResponse.json({
        success: true,
        connected: false,
        serverTime: Date.now(),
        orders: [],
      });
    }

    const db = await getMongoDb();
    if (!db) {
      return NextResponse.json({
        success: true,
        connected: false,
        serverTime: Date.now(),
        orders: [],
      });
    }

    const url = new URL(req.url);
    const outletId = req.headers.get('x-outlet-id') || process.env.RESTAURANT_ID || 'shifa-hotel';
    await touchPosPresence(outletId);
    const sinceParam = Number(url.searchParams.get('since') || '0');
    const since = Number.isFinite(sinceParam) && sinceParam > 0 ? sinceParam : 0;
    const cursorParam = String(url.searchParams.get('cursor') || '').trim();
    const limitParam = Math.max(50, Math.min(500, Number(url.searchParams.get('limit') || '200') || 200));
    const includeCatalog = url.searchParams.get('includeCatalog') === '1';

    const query: Record<string, any> = { outletId };
    if (cursorParam && cursorParam.includes('_')) {
      const sepIdx = cursorParam.indexOf('_');
      const cursorTs = Number(cursorParam.slice(0, sepIdx));
      const cursorId = cursorParam.slice(sepIdx + 1);
      if (Number.isFinite(cursorTs) && cursorTs > 0 && cursorId) {
        query.$or = [
          { updatedAt: { $gt: cursorTs } },
          { updatedAt: cursorTs, id: { $gt: cursorId } },
        ];
      }
    } else if (since > 0) {
      query.$or = [
        { updatedAt: { $gt: since } },
        { createdAt: { $gt: since } },
        { settledAt: { $gt: since } },
      ];
    }

    const rawOrders = await db
      .collection('orders_active')
      .find(query, { projection: { _id: 0 } })
      .sort({ updatedAt: 1, createdAt: 1, id: 1 })
      .limit(limitParam + 1)
      .toArray();

    const hasMore = rawOrders.length > limitParam;
    const orders = hasMore ? rawOrders.slice(0, limitParam) : rawOrders;
    const lastOrd = orders.length > 0 ? orders[orders.length - 1] : null;
    const nextCursor = hasMore && lastOrd
      ? `${Number(lastOrd.updatedAt || lastOrd.settledAt || lastOrd.createdAt || 0)}_${String(lastOrd.id || '')}`
      : null;

    let catalog: { categories: any[]; items: any[]; settings: Record<string, any> } | undefined;
    if (includeCatalog) {
      const [categories, items, settings] = await Promise.all([
        getMongoCategories(outletId),
        getMongoItems(outletId),
        getMongoSettings(outletId),
      ]);
      catalog = {
        categories: categories || [],
        items: items || [],
        settings: settings || {},
      };
    }

    const waiterCalls = await listPendingWaiterCalls(outletId);

    return NextResponse.json({
      success: true,
      connected: true,
      serverTime: Date.now(),
      orders,
      hasMore,
      nextCursor,
      waiterCalls,
      ...(catalog ? { catalog } : {}),
    });
  } catch (err: any) {
    console.error('Sync pull API error:', err);
    return NextResponse.json(
      { success: false, error: err?.message || 'Sync pull failed', orders: [] },
      { status: 500 },
    );
  }
}
