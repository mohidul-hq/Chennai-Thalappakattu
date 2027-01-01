import { Db } from 'mongodb';

let indexesInitialized = false;

/**
 * Initializes minimal, lean compound indexes on MongoDB collections.
 * Only runs once per server runtime to conserve memory and execution time.
 */
export async function ensureMongoIndexes(db: Db): Promise<void> {
  if (indexesInitialized) return;

  try {
    await Promise.all([
      db.collection('outlets').createIndex({ outletId: 1 }, { unique: true, background: true }),
      db.collection('categories').createIndex({ outletId: 1, sortOrder: 1 }, { background: true }),
      db.collection('menu_items').createIndex({ outletId: 1, categoryId: 1, status: 1 }, { background: true }),
      db.collection('menu_items').createIndex({ outletId: 1, id: 1 }, { background: true }),
      db.collection('orders_active').createIndex({ outletId: 1, status: 1, updatedAt: -1 }, { background: true }),
      db.collection('orders_active').createIndex({ outletId: 1, id: 1 }, { unique: true, background: true }),
      db.collection('orders_active').createIndex({ outletId: 1, createdAt: -1 }, { background: true }),
      db.collection('orders_active').createIndex({ outletId: 1, businessDateKey: 1, createdAt: -1 }, { background: true }),
      db.collection('orders_active').createIndex({ outletId: 1, businessDateKey: 1, isSettled: 1 }, { background: true }),
      db.collection('orders_active').createIndex({ outletId: 1, isSettled: 1, createdAt: -1 }, { background: true }),
      db.collection('orders_active').createIndex({ outletId: 1, isSettled: 1, status: 1, createdAt: -1 }, { background: true }),
      db.collection('orders_active').createIndex({ outletId: 1, idempotencyKeys: 1 }, { background: true, sparse: true }),
      db.collection('orders_active').createIndex({ outletId: 1, invoiceNo: 1 }, { background: true, sparse: true }),
      db.collection('orders_active').createIndex({ outletId: 1, trackingToken: 1 }, { unique: true, background: true, sparse: true }),
      db.collection('orders_active').createIndex({ outletId: 1, updatedAt: -1, id: 1 }, { background: true }),
      db.collection('orders_history').createIndex({ outletId: 1, createdAt: -1 }, { background: true }),
      db.collection('orders_history').createIndex({ outletId: 1, id: 1 }, { unique: true, background: true }),
      db.collection('orders_history').createIndex({ outletId: 1, businessDateKey: 1, createdAt: -1 }, { background: true }),
      db.collection('orders_history').createIndex({ outletId: 1, businessDateKey: 1, isSettled: 1 }, { background: true }),
      db.collection('orders_history').createIndex({ outletId: 1, isSettled: 1, createdAt: -1 }, { background: true }),
      db.collection('orders_history').createIndex({ outletId: 1, businessDateKey: 1 }, { background: true }),
      db.collection('orders_history').createIndex({ outletId: 1, invoiceNo: 1 }, { background: true, sparse: true }),
      db.collection('orders_history').createIndex({ outletId: 1, updatedAt: -1, id: 1 }, { background: true }),
      db.collection('daily_sales_reports').createIndex({ outletId: 1, dateKey: -1 }, { unique: true, background: true }),
      db.collection('daily_reports').createIndex({ outletId: 1 }, { unique: true, background: true }),
      db.collection('counters').createIndex(
        { outletId: 1, name: 1 },
        { name: 'outletId_1_name_1_unique', unique: true, background: true },
      ),
      db.collection('outlet_settings').createIndex({ outletId: 1 }, { unique: true, background: true }),
      db.collection('_qr_readiness').createIndex({ outletId: 1 }, { unique: true, background: true }),
      db.collection('_qr_readiness').createIndex({ updatedAt: -1 }, { background: true }),
      db.collection('_qr_capacity').createIndex({ outletId: 1 }, { unique: true, background: true }),
      db.collection('system_maintenance_logs').createIndex({ timestamp: -1 }, { background: true }),
    ]);

    indexesInitialized = true;
  } catch (err) {
    throw new Error(`[MongoDB] Required index initialization failed: ${(err as Error)?.message}`);
  }
}
