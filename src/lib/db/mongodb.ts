import dns from 'dns';
import { MongoClient, Db } from 'mongodb';
import type { DatabaseStorageMetrics } from './types';

// On Windows, Node's default resolver frequently fails with ECONNREFUSED for MongoDB SRV records.
// Set fallback public DNS servers if on Windows to guarantee stable Atlas connection.
if (typeof window === 'undefined' && process.platform === 'win32') {
  try {
    dns.setServers(['8.8.8.8', '1.1.1.1']);
  } catch {
    // ignore
  }
}

const uri = process.env.MONGODB_URI || '';
const dbName = process.env.MONGODB_DB_NAME || (process.env.RESTAURANT_ID ? `${process.env.RESTAURANT_ID}_db` : 'Chennai-Thalappakattu_db');

interface GlobalMongo {
  _mongoClientPromise?: Promise<MongoClient>;
}

const globalWithMongo = globalThis as typeof globalThis & GlobalMongo;

let clientPromise: Promise<MongoClient> | null = null;

export function isMongoConfigured(): boolean {
  return Boolean(uri && uri.trim().startsWith('mongodb'));
}

export function getMongoClientPromise(): Promise<MongoClient> | null {
  if (!isMongoConfigured()) {
    return null;
  }

  const createConnectPromise = () => {
    const isServerless = Boolean(process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME);
    const client = new MongoClient(uri, {
      maxPoolSize: isServerless ? 10 : 50,
      minPoolSize: isServerless ? 1 : 5,
      connectTimeoutMS: 5000,
      serverSelectionTimeoutMS: 5000,
      socketTimeoutMS: 15000,
    });
    return client.connect().catch((err) => {
      // Critical: Clear failed cached promise so future requests can reconnect once Atlas recovers
      if (process.env.NODE_ENV === 'development') {
        globalWithMongo._mongoClientPromise = undefined;
      } else {
        clientPromise = null;
      }
      throw err;
    });
  };

  if (process.env.NODE_ENV === 'development') {
    if (!globalWithMongo._mongoClientPromise) {
      globalWithMongo._mongoClientPromise = createConnectPromise();
    }
    return globalWithMongo._mongoClientPromise;
  } else {
    if (!clientPromise) {
      clientPromise = createConnectPromise();
    }
    return clientPromise;
  }
}

export async function getMongoDb(): Promise<Db | null> {
  const promise = getMongoClientPromise();
  if (!promise) return null;

  try {
    const client = await promise;
    return client.db(dbName);
  } catch (err) {
    console.warn('[MongoDB] Connection attempt failed, falling back to local storage:', (err as Error)?.message);
    return null;
  }
}

/**
 * Strictly obtains a connected MongoDB Db instance or throws an explicit error.
 * Never suppresses connection failures so write pipelines can trigger resilient fallbacks.
 */
export async function getMongoDbStrict(): Promise<Db> {
  const promise = getMongoClientPromise();
  if (!promise) {
    throw new Error('[MongoDB] Database URI is not configured');
  }

  try {
    const client = await promise;
    return client.db(dbName);
  } catch (err: any) {
    // Reset cached promise in case an existing client died after initial connect
    if (process.env.NODE_ENV === 'development') {
      globalWithMongo._mongoClientPromise = undefined;
    } else {
      clientPromise = null;
    }
    throw new Error(`[MongoDB] Database unavailable: ${err?.message || 'Connection failed'}`);
  }
}

/**
 * Lightweight database health probe with strict timeout for heartbeat & sync checks.
 */
export async function pingMongoHealth(timeoutMs = 2500): Promise<boolean> {
  if (!isMongoConfigured()) return true;
  try {
    const db = await Promise.race([
      getMongoDbStrict(),
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error('MongoDB ping connection timeout')), timeoutMs)
      ),
    ]);
    await Promise.race([
      db.command({ ping: 1 }),
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error('MongoDB ping command timeout')), timeoutMs)
      ),
    ]);
    return true;
  } catch {
    return false;
  }
}

/**
 * Returns accurate storage footprint metrics directly from MongoDB Atlas stats.
 * Uses 512 MB as the strict Atlas M0 ceiling.
 */
export async function getDatabaseStorageMetrics(outletId: string = 'shifa-hotel'): Promise<DatabaseStorageMetrics> {
  const defaultMetrics: DatabaseStorageMetrics = {
    connected: false,
    dbName,
    totalSizeMB: 0,
    dataSizeMB: 0,
    storageSizeMB: 0,
    indexSizeMB: 0,
    maxTierMB: 512,
    usagePercentage: 0,
    isAbove85Percent: false,
    historicalOrdersCount: 0,
    activeOrdersCount: 0,
    dailyReportsCount: 0,
    oldestOrderDate: null,
    newestOrderDate: null,
    retentionWindowDays: 365,
  };

  const db = await getMongoDb();
  if (!db) return defaultMetrics;

  try {
    // MongoDB dbStats command in Megabytes
    const stats = await db.command({ dbStats: 1, scale: 1024 * 1024 });

    const dataSizeMB = Math.round((Number(stats.dataSize) || 0) * 100) / 100;
    const storageSizeMB = Math.round((Number(stats.storageSize) || 0) * 100) / 100;
    const indexSizeMB = Math.round((Number(stats.indexSize) || 0) * 100) / 100;
    const totalSizeMB = Math.round((storageSizeMB + indexSizeMB) * 100) / 100;
    const maxTierMB = 512;
    const usagePercentage = Math.round((totalSizeMB / maxTierMB) * 10000) / 100;
    const isAbove85Percent = usagePercentage >= 85;

    const [histCount, activeCount, reportCount, oldestOrder, newestOrder] = await Promise.all([
      db.collection('orders_history').countDocuments({ outletId }),
      db.collection('orders_active').countDocuments({ outletId }),
      db.collection('daily_sales_reports').countDocuments({ outletId }),
      db.collection('orders_history').find({ outletId }).sort({ createdAt: 1 }).limit(1).project({ createdAt: 1, businessDateKey: 1 }).toArray(),
      db.collection('orders_history').find({ outletId }).sort({ createdAt: -1 }).limit(1).project({ createdAt: 1, businessDateKey: 1 }).toArray(),
    ]);

    const oldest = oldestOrder[0];
    const newest = newestOrder[0];

    return {
      connected: true,
      dbName,
      totalSizeMB,
      dataSizeMB,
      storageSizeMB,
      indexSizeMB,
      maxTierMB,
      usagePercentage,
      isAbove85Percent,
      historicalOrdersCount: histCount,
      activeOrdersCount: activeCount,
      dailyReportsCount: reportCount,
      oldestOrderDate: oldest?.businessDateKey || (oldest?.createdAt ? new Date(oldest.createdAt).toISOString().split('T')[0] : null),
      newestOrderDate: newest?.businessDateKey || (newest?.createdAt ? new Date(newest.createdAt).toISOString().split('T')[0] : null),
      retentionWindowDays: 365,
    };
  } catch (err) {
    console.error('[MongoDB] Error reading dbStats:', err);
    return {
      ...defaultMetrics,
      connected: true,
    };
  }
}
