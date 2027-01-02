import { getMongoDb, getMongoDbStrict } from './mongodb';
import { ensureMongoIndexes } from './indexes';
import { runAutoMigration } from './migration';
import { executeDataRetentionPolicy } from './retentionManager';
import type { DailyReportSummary, DailyReportsStore } from '@/lib/reports';
import { getBusinessDateKey } from '@/lib/reports';

const setupPromises = new Map<string, Promise<void>>();

async function scheduleSetupOnce(db: Awaited<ReturnType<typeof getMongoDbStrict>>, outletId: string) {
  let setupPromise = setupPromises.get(outletId);
  if (!setupPromise) {
    setupPromise = Promise.all([
      ensureMongoIndexes(db),
      runAutoMigration(outletId),
    ]).then(() => undefined).catch((error) => {
      setupPromises.delete(outletId);
      throw error;
    });
    setupPromises.set(outletId, setupPromise);
  }
  await setupPromise;
}

async function ensureReady(outletId: string) {
  const db = await getMongoDb();
  if (!db) return null;
  await scheduleSetupOnce(db, outletId);
  return db;
}

async function ensureReadyStrict(outletId: string) {
  const db = await getMongoDbStrict();
  await scheduleSetupOnce(db, outletId);
  return db;
}

// ==========================================
// CATALOG & SETTINGS REPOSITORY
// ==========================================

export async function getMongoCategories(outletId: string): Promise<any[] | null> {
  const db = await ensureReady(outletId);
  if (!db) return null;

  try {
    const docs = await db.collection('categories').find({ outletId }).sort({ sortOrder: 1, id: 1 }).toArray();
    return docs.map(d => ({ id: d.id, name: d.name, status: d.status }));
  } catch (err) {
    console.error('[Repository] getMongoCategories error:', err);
    return null;
  }
}

export async function saveMongoCategories(outletId: string, categories: any[]): Promise<boolean> {
  if (!Array.isArray(categories) || categories.length === 0) {
    console.warn('[Repository] saveMongoCategories rejected: empty or non-array categories supplied (safety block)');
    return false;
  }

  const db = await ensureReady(outletId);
  if (!db) return false;

  try {
    const validCatIds = new Set(categories.map((c) => c.id).filter((id) => id != null));
    const ops = categories.map((c, index) => ({
      updateOne: {
        filter: { outletId, id: c.id },
        update: {
          $set: {
            outletId,
            id: c.id,
            name: c.name,
            status: c.status || 'Active',
            sortOrder: index + 1,
          },
        },
        upsert: true,
      },
    }));
    await db.collection('categories').bulkWrite(ops, { ordered: false });
    await db.collection('categories').deleteMany({
      outletId,
      id: { $nin: Array.from(validCatIds) },
    });
    return true;
  } catch (err) {
    console.error('[Repository] saveMongoCategories error:', err);
    return false;
  }
}

export async function getMongoItems(outletId: string): Promise<any[] | null> {
  const db = await ensureReady(outletId);
  if (!db) return null;

  try {
    const docs = await db.collection('menu_items').find({ outletId }).sort({ sortOrder: 1, id: 1 }).toArray();
    return docs.map(d => ({
      id: d.id,
      name: d.name,
      categoryId: d.categoryId,
      price: d.price,
      dietary: d.dietary,
      status: d.status,
      image: d.image,
      description: d.description,
      isSpecial: d.isSpecial,
      code: d.code || (d.id ? String(d.id) : undefined),
    }));
  } catch (err) {
    console.error('[Repository] getMongoItems error:', err);
    return null;
  }
}

export async function saveMongoItems(outletId: string, items: any[]): Promise<boolean> {
  if (!Array.isArray(items) || items.length === 0) {
    console.warn('[Repository] saveMongoItems rejected: empty or non-array items supplied (safety block)');
    return false;
  }

  const db = await ensureReady(outletId);
  if (!db) return false;

  try {
    const validItemIds = new Set(items.map((i) => i.id).filter((id) => id != null));
    const ops = items.map((i, index) => ({
      updateOne: {
        filter: { outletId, id: i.id },
        update: {
          $set: {
            outletId,
            id: i.id,
            name: i.name,
            categoryId: i.categoryId,
            price: i.price,
            dietary: i.dietary || 'Non-Veg',
            status: i.status || 'Available',
            image: i.image || '',
            description: i.description || '',
            isSpecial: Boolean(i.isSpecial),
            sortOrder: index + 1,
            code: i.code ? String(i.code).trim() : (i.id ? String(i.id) : ''),
          },
        },
        upsert: true,
      },
    }));
    await db.collection('menu_items').bulkWrite(ops, { ordered: false });
    await db.collection('menu_items').deleteMany({
      outletId,
      id: { $nin: Array.from(validItemIds) },
    });
    return true;
  } catch (err) {
    console.error('[Repository] saveMongoItems error:', err);
    return false;
  }
}

export async function getMongoSettings(outletId: string): Promise<any | null> {
  const db = await ensureReady(outletId);
  if (!db) return null;

  try {
    const doc = await db.collection('outlet_settings').findOne({ outletId });
    return doc?.settings || null;
  } catch (err) {
    console.error('[Repository] getMongoSettings error:', err);
    return null;
  }
}

export async function saveMongoSettings(outletId: string, settings: any): Promise<boolean> {
  const db = await ensureReady(outletId);
  if (!db) return false;

  try {
    await db.collection('outlet_settings').updateOne(
      { outletId },
      {
        $set: {
          outletId,
          settings,
          updatedAt: Date.now(),
        },
      },
      { upsert: true }
    );
    return true;
  } catch (err) {
    console.error('[Repository] saveMongoSettings error:', err);
    return false;
  }
}

// ==========================================
// ACTIVE & HISTORICAL ORDERS REPOSITORY
// ==========================================

export async function getMongoActiveOrders(
  outletId: string,
  options?: { filterDate?: string; includeAllDates?: boolean }
): Promise<any[] | null> {
  const db = await ensureReady(outletId);
  if (!db) return null;

  try {
    const targetDate = options?.filterDate || getBusinessDateKey();
    let query: any = { outletId };

    if (!options?.includeAllDates) {
      // Filter by date when fetching live orders:
      // Include orders matching today's business date key OR currently active unsettled dining tables
      query = {
        outletId,
        $or: [
          { businessDateKey: targetDate },
          {
            isSettled: false,
            status: { $nin: ['Cancelled', 'cancelled', 'Completed', 'completed'] },
            createdAt: { $gte: Date.now() - 16 * 60 * 60 * 1000 },
          },
        ],
      };
    }

    const docs = await db.collection('orders_active')
      .find(query, {
        projection: {
          items: 1,
          kotBatches: 1,
          pendingKotBatch: 1,
          id: 1,
          tableNumber: 1,
          customerName: 1,
          waiterName: 1,
          status: 1,
          source: 1,
          orderType: 1,
          isCustomerOrder: 1,
          isPosOrder: 1,
          deviceId: 1,
          trackingToken: 1,
          tokenNumber: 1,
          isSettled: 1,
          paymentMode: 1,
          splitPayment: 1,
          totalAmount: 1,
          subtotal: 1,
          discountAmount: 1,
          taxAmount: 1,
          packingCharge: 1,
          roundOff: 1,
          createdAt: 1,
          updatedAt: 1,
          settledAt: 1,
          cancelledAt: 1,
          cancelReason: 1,
          invoiceNo: 1,
          businessDateKey: 1,
          outletId: 1,
          idempotencyKey: 1,
          idempotencyKeys: 1,
        },
      })
      .sort({ createdAt: -1 })
      .limit(500)
      .toArray();
    const rawOrders = docs.map(d => {
      const { _id, ...rest } = d;
      return rest;
    });

    if (options?.includeAllDates) {
      return rawOrders;
    }

    // Precise filter: return only orders belonging to current day's business shift,
    // plus any active unsettled dining tables that haven't concluded yet.
    return rawOrders.filter((o: any) => {
      if (!o) return false;
      const orderDate = o.businessDateKey || getBusinessDateKey(o.createdAt || Date.now());
      if (orderDate === targetDate) return true;
      const s = String(o.status || '').toLowerCase().trim();
      const isUnsettledTable = !o.isSettled && s !== 'cancelled' && s !== 'completed';
      const isRecent = Number(o.createdAt || 0) >= Date.now() - 16 * 60 * 60 * 1000;
      return isUnsettledTable && isRecent;
    });
  } catch (err) {
    console.error('[Repository] getMongoActiveOrders error:', err);
    return null;
  }
}

/**
 * High-performance indexed orders query by date range directly in MongoDB.
 * Avoids loading the full database into memory and uses compound B-tree indexes.
 */
export async function getMongoOrdersByDateFilter(
  outletId: string,
  filter: {
    dateRange: 'today' | 'yesterday' | '7days' | '30days' | 'all' | 'custom';
    startDate?: string;
    endDate?: string;
    limit?: number;
  }
): Promise<any[]> {
  const db = await ensureReady(outletId);
  if (!db) return [];

  try {
    const limit = filter.limit || 1000;
    const todayKey = getBusinessDateKey();
    const yesterdayDate = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const yKey = getBusinessDateKey(yesterdayDate.getTime());
    if (filter.dateRange === 'today') {
      const docs = await db.collection('orders_active').find({
        outletId,
        businessDateKey: todayKey,
      }).sort({ createdAt: -1 }).limit(limit).toArray();

      return docs.map(d => {
        const { _id, ...rest } = d;
        return rest;
      }).filter((o: any) => {
        const orderDate = o.businessDateKey || getBusinessDateKey(o.createdAt || Date.now());
        return orderDate === todayKey;
      });
    }

    let historyQuery: any = { outletId };
    if (filter.dateRange === 'yesterday') {
      historyQuery = { outletId, businessDateKey: yKey };
    } else if (filter.dateRange === '7days') {
      historyQuery = { outletId, createdAt: { $gte: Date.now() - 7 * 24 * 60 * 60 * 1000 } };
    } else if (filter.dateRange === '30days') {
      historyQuery = { outletId, createdAt: { $gte: Date.now() - 30 * 24 * 60 * 60 * 1000 } };
    } else if (filter.dateRange === 'custom' && filter.startDate && filter.endDate) {
      const startMs = new Date(`${filter.startDate}T00:00:00`).getTime();
      const endMs = new Date(`${filter.endDate}T23:59:59.999`).getTime();
      historyQuery = { outletId, createdAt: { $gte: startMs, $lte: endMs } };
    }

    const archiveProjection = { pendingKotBatch: 0, kotBatches: 0 };
    const [historyDocs, activeDocs] = await Promise.all([
      db.collection('orders_history').find(historyQuery, { projection: archiveProjection }).sort({ createdAt: -1 }).limit(limit).toArray(),
      db.collection('orders_active').find(historyQuery, { projection: archiveProjection }).sort({ createdAt: -1 }).limit(limit).toArray(),
    ]);

    const map = new Map<string, any>();
    activeDocs.forEach(d => {
      const { _id, ...rest } = d;
      if (rest.id) map.set(rest.id, rest);
    });
    historyDocs.forEach(d => {
      const { _id, ...rest } = d;
      if (rest.id && !map.has(rest.id)) map.set(rest.id, rest);
    });

    return Array.from(map.values()).sort((a, b) => Number(b.createdAt || 0) - Number(a.createdAt || 0));
  } catch (err) {
    console.error('[Repository] getMongoOrdersByDateFilter error:', err);
    return [];
  }
}

export async function saveMongoActiveOrders(
  outletId: string,
  orders: any[],
  changedOrders?: any[]
): Promise<boolean> {
  if (!Array.isArray(orders)) {
    throw new Error('[Repository] saveMongoActiveOrders rejected: non-array orders supplied');
  }

  const db = await ensureReadyStrict(outletId);

  try {
    // High-performance selective write: if specific changed orders are specified,
    // only upsert those documents to minimize network bandwidth and database write latency.
    const isSelective = Array.isArray(changedOrders) && changedOrders.length > 0;
    const targetOrders = isSelective ? changedOrders : orders;

    if (targetOrders.length > 0) {
      const ops = targetOrders
        .filter((o) => o?.id)
        .map((o) => {
          const cleanOrder: Record<string, any> = {
            ...o,
            outletId,
            businessDateKey: o.businessDateKey || getBusinessDateKey(o.createdAt || Date.now()),
          };
          delete cleanOrder._id;
          // MongoDB sparse unique index on trackingToken still indexes null/"" values — omit when empty
          if (!cleanOrder.trackingToken) {
            delete cleanOrder.trackingToken;
          }
          return {
            replaceOne: {
              filter: { outletId, id: o.id },
              replacement: cleanOrder,
              upsert: true,
            },
          };
        });
      if (ops.length > 0) {
        try {
          await db.collection('orders_active').bulkWrite(ops, { ordered: false });
        } catch (bulkErr: any) {
          const isDup = bulkErr?.code === 11000 || String(bulkErr?.message || '').includes('E11000');
          if (!isDup) throw bulkErr;
          // Retry per-order so a single legacy index collision (e.g. id_1 or trackingToken_1) never blocks all pending orders
          for (const op of ops) {
            const doc = op.replaceOne.replacement;
            try {
              await db.collection('orders_active').replaceOne(
                { outletId, id: doc.id },
                doc,
                { upsert: true }
              );
            } catch (itemErr: any) {
              const msg = String(itemErr?.message || '');
              if (itemErr?.code === 11000 || msg.includes('E11000')) {
                const { trackingToken: _dropTok, ...withoutTok } = doc;
                try {
                  await db.collection('orders_active').updateOne(
                    { id: doc.id },
                    { $set: withoutTok, $unset: { trackingToken: '' } },
                    { upsert: true }
                  );
                } catch (fallbackErr: any) {
                  console.warn(`[Repository] Skipping unresolvable duplicate order ${doc.id}:`, fallbackErr?.message);
                }
              } else {
                throw itemErr;
              }
            }
          }
        }
      }
    }

    // Full active list sync: delete any active orders not present in current active list
    if (!isSelective) {
      const activeIds = orders.map((o) => o?.id).filter(Boolean);
      await db.collection('orders_active').deleteMany({
        outletId,
        id: { $nin: activeIds },
      });
    }

    return true;
  } catch (err: any) {
    console.error('[Repository] saveMongoActiveOrders error:', err);
    throw new Error(`[MongoDB] Failed to save active orders: ${err?.message || 'Database write failed'}`);
  }
}

export async function appendMongoOrdersHistory(outletId: string, ordersToArchive: any[]): Promise<boolean> {
  if (!ordersToArchive || ordersToArchive.length === 0) return true;

  const db = await ensureReadyStrict(outletId);

  try {
    const operations = ordersToArchive.filter(o => o?.id).map(o => {
      const cleanOrder: Record<string, any> = {
        ...o,
        outletId,
        businessDateKey: o.businessDateKey || getBusinessDateKey(o.createdAt || Date.now()),
        settledAt: o.settledAt || Date.now(),
      };
      delete cleanOrder._id;
      if (!cleanOrder.trackingToken) {
        delete cleanOrder.trackingToken;
      }
      return {
        updateOne: {
          filter: { outletId, id: o.id },
          update: {
            $set: cleanOrder,
          },
          upsert: true,
        },
      };
    });

    if (operations.length > 0) {
      await db.collection('orders_history').bulkWrite(operations, { ordered: false });
    }
    return true;
  } catch (err: any) {
    console.error('[Repository] appendMongoOrdersHistory error:', err);
    throw new Error(`[MongoDB] Failed to archive orders history: ${err?.message || 'Database write failed'}`);
  }
}

export async function getMongoArchivedOrders(outletId: string, limit: number = 100): Promise<any[] | null> {
  const db = await ensureReady(outletId);
  if (!db) return null;

  try {
    const docs = await db
      .collection('orders_history')
      .find({ outletId })
      .sort({ createdAt: -1 })
      .limit(limit)
      .toArray();

    return docs.map(d => {
      const { _id, ...rest } = d;
      return rest;
    });
  } catch (err) {
    console.error('[Repository] getMongoArchivedOrders error:', err);
    return null;
  }
}

// ==========================================
// DAILY REPORTS & ANALYTICS REPOSITORY
// ==========================================

export async function getMongoDailyReportsStore(outletId: string): Promise<DailyReportsStore | null> {
  const db = await ensureReady(outletId);
  if (!db) return null;

  try {
    // Fast indexed exact-match lookup first; only fall back to case-insensitive regex if empty
    let [reports, metaDoc] = await Promise.all([
      db
        .collection('daily_sales_reports')
        .find({ outletId })
        .sort({ dateKey: -1 })
        .limit(365) // 1 full year of daily Z-reports instantly accessible
        .toArray(),
      db.collection('counters').findOne({ outletId, name: 'daily_reports_meta' }),
    ]);

    if (reports.length === 0 && !metaDoc) {
      const outletRegex = { $regex: new RegExp(`^${outletId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') };
      [reports, metaDoc] = await Promise.all([
        db
          .collection('daily_sales_reports')
          .find({ outletId: outletRegex })
          .sort({ dateKey: -1 })
          .limit(365)
          .toArray(),
        db.collection('counters').findOne({ outletId: outletRegex, name: 'daily_reports_meta' }),
      ]);
    }
    const lastResetBusinessDate = metaDoc?.lastResetBusinessDate || getBusinessDateKey();

    const cleanReports: DailyReportSummary[] = reports.map(r => ({
      dateKey: r.dateKey,
      formattedDate: r.formattedDate,
      closedAt: r.closedAt,
      isAutoClosed: Boolean(r.isAutoClosed),
      totalOrders: Number(r.totalOrders) || 0,
      dineInOrders: Number(r.dineInOrders) || 0,
      takeawayOrders: Number(r.takeawayOrders) || 0,
      completedOrders: Number(r.completedOrders) || 0,
      cancelledOrders: Number(r.cancelledOrders) || 0,
      totalRevenue: Number(r.totalRevenue) || 0,
      cashRevenue: Number(r.cashRevenue) || 0,
      upiRevenue: Number(r.upiRevenue) || 0,
      cardRevenue: Number(r.cardRevenue) || 0,
      totalDiscount: Number(r.totalDiscount) || 0,
      totalTax: Number(r.totalTax) || 0,
      itemsSold: Array.isArray(r.itemsSold) ? r.itemsSold : [],
    }));

    return {
      lastResetBusinessDate,
      reports: cleanReports,
    };
  } catch (err) {
    console.error('[Repository] getMongoDailyReportsStore error:', err);
    return null;
  }
}

export async function saveMongoDailyReportsStore(outletId: string, store: DailyReportsStore): Promise<boolean> {
  const db = await ensureReadyStrict(outletId);

  try {
    // Persist lastResetBusinessDate so server restarts and lambdas retain accurate shift state
    if (store.lastResetBusinessDate) {
      await db.collection('counters').updateOne(
        { outletId, name: 'daily_reports_meta' },
        { $set: { lastResetBusinessDate: store.lastResetBusinessDate, updatedAt: new Date() } },
        { upsert: true }
      );
    }

    if (Array.isArray(store.reports) && store.reports.length > 0) {
      // Safeguard: Never allow an empty 0-order report to overwrite an existing day with valid sales in MongoDB
      const ops = store.reports.map(r => {
        const isEmptyReport = (Number(r.totalOrders) || 0) === 0 && (Number(r.totalRevenue) || 0) === 0;
        return {
          updateOne: {
            filter: isEmptyReport
              ? {
                  outletId,
                  dateKey: r.dateKey,
                  $or: [{ totalOrders: 0 }, { totalOrders: { $exists: false } }],
                }
              : { outletId, dateKey: r.dateKey },
            update: {
              $set: {
                ...r,
                outletId,
                updatedAt: Date.now(),
              },
            },
            upsert: !isEmptyReport,
          },
        };
      });
      await db.collection('daily_sales_reports').bulkWrite(ops, { ordered: false });
    }
    return true;
  } catch (err: any) {
    console.error('[Repository] saveMongoDailyReportsStore error:', err);
    throw new Error(`[MongoDB] Failed to save daily reports: ${err?.message || 'Database write failed'}`);
  }
}

/**
 * Triggers the 1-Year Retention and 85% Auto-Pruning Engine
 */
export async function runMongoRetentionCheck(outletId: string, forceCheck = false) {
  return await executeDataRetentionPolicy(outletId, forceCheck);
}
