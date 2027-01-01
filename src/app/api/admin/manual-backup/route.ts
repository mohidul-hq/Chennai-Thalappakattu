import { NextRequest, NextResponse } from 'next/server';
import fs from 'fs';
import path from 'path';
import { verifySessionToken } from '@/lib/session';
import { isMongoConfigured } from '@/lib/db/mongodb';
import {
  saveMongoActiveOrders,
  appendMongoOrdersHistory,
  saveMongoCategories,
  saveMongoItems,
  saveMongoSettings,
  saveMongoDailyReportsStore,
  getMongoActiveOrders,
} from '@/lib/db/repository';
import {
  resolveSqliteDbPath,
  isServerSqliteAvailable,
  getSqliteActiveOrders,
  getSqliteCatalog,
  getSqliteHistoricalZReports,
  upsertRemoteOrdersIntoSqlite,
  backupSqliteDatabase,
} from '@/lib/serverSqlite';
import { getBusinessDateKey } from '@/lib/reports';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const authCookie = req.cookies.get('admin_session');
    const isValid = await verifySessionToken(authCookie?.value);
    if (!isValid) {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }

    const body = await req.json().catch(() => ({}));
    const clientOrders = Array.isArray(body?.orders) ? body.orders : [];
    const clientReports = Array.isArray(body?.reports) ? body.reports : [];

    const outletId = process.env.RESTAURANT_ID || 'shifa-hotel';
    const isServerless = Boolean(process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME);
    const sqlitePath = !isServerless ? resolveSqliteDbPath() : '';
    const hasSqlite = Boolean(sqlitePath && fs.existsSync(sqlitePath) && isServerSqliteAvailable(sqlitePath));

    let sqliteBackupPath: string | null = null;
    let pushedOrders = 0;
    let pulledOrders = 0;
    let pushedReports = 0;
    let pushedCatalog = false;
    let remoteOrdersForClient: any[] | undefined;

    // 1. Local SQLite online WAL-safe snapshot backup
    if (hasSqlite && sqlitePath) {
      try {
        const backupDir = path.join(path.dirname(sqlitePath), 'backups');
        fs.mkdirSync(backupDir, { recursive: true });
        const stamp = new Date().toISOString().replace(/[:.]/g, '-');
        const dest = path.join(backupDir, `flowpos-manual-${stamp}.sqlite3`);
        await backupSqliteDatabase(sqlitePath, dest);
        sqliteBackupPath = dest;
      } catch (err) {
        console.warn('[ManualBackup] SQLite snapshot failed:', (err as Error)?.message);
      }
    }

    // 2. Bidirectional sync between SQLite (server-side or Electron client payload) and MongoDB
    if (isMongoConfigured()) {
      const ordersToPush = hasSqlite && sqlitePath
        ? getSqliteActiveOrders(sqlitePath, 500, true)
        : clientOrders;

      if (ordersToPush.length > 0) {
        await saveMongoActiveOrders(outletId, ordersToPush, ordersToPush);
        const settled = ordersToPush.filter(
          (o: any) => o?.isSettled || o?.status === 'Completed' || o?.status === 'Cancelled',
        );
        if (settled.length > 0) {
          await appendMongoOrdersHistory(outletId, settled);
        }
        pushedOrders = ordersToPush.length;
      }

      if (hasSqlite && sqlitePath) {
        const catalog = getSqliteCatalog(sqlitePath);
        if (catalog) {
          if (Array.isArray(catalog.categories) && catalog.categories.length > 0) {
            await saveMongoCategories(outletId, catalog.categories);
          }
          if (Array.isArray(catalog.items) && catalog.items.length > 0) {
            await saveMongoItems(outletId, catalog.items);
          }
          if (catalog.settings && Object.keys(catalog.settings).length > 0) {
            await saveMongoSettings(outletId, catalog.settings);
          }
          pushedCatalog = true;
        }
      }

      const reportsToPush = hasSqlite && sqlitePath
        ? getSqliteHistoricalZReports(sqlitePath, 30)
        : clientReports;

      if (reportsToPush.length > 0) {
        await saveMongoDailyReportsStore(outletId, {
          reports: reportsToPush as any[],
          lastResetBusinessDate: getBusinessDateKey(),
        });
        pushedReports = reportsToPush.length;
      }

      const remoteOrders = await getMongoActiveOrders(outletId, {
        filterDate: getBusinessDateKey(),
        includeAllDates: false,
      });
      if (Array.isArray(remoteOrders) && remoteOrders.length > 0) {
        if (hasSqlite && sqlitePath) {
          pulledOrders = upsertRemoteOrdersIntoSqlite(sqlitePath, remoteOrders);
        } else {
          pulledOrders = remoteOrders.length;
          remoteOrdersForClient = remoteOrders;
        }
      }
    }

    return NextResponse.json({
      success: true,
      mongoConfigured: isMongoConfigured(),
      hasSqlite,
      sqliteBackupPath,
      pushedOrders,
      pulledOrders,
      pushedReports,
      pushedCatalog,
      remoteOrders: remoteOrdersForClient,
      timestamp: Date.now(),
    });
  } catch (err: any) {
    console.error('[ManualBackup] Error:', err);
    return NextResponse.json(
      { success: false, error: err?.message || 'Manual backup failed' },
      { status: 500 },
    );
  }
}
