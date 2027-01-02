'use server'

import fs from 'fs/promises';
import fsSync from 'fs';
import path from 'path';
import os from 'os';
import { exec, execFile } from 'child_process';
import util from 'util';
import { revalidatePath } from 'next/cache';
import { cookies, headers } from 'next/headers';
import crypto from 'crypto';
import { AsyncLocalStorage } from 'async_hooks';
import Redis from 'ioredis';
import {
  type DailyReportSummary,
  type DailyReportsStore,
  getBusinessDateKey,
  formatBusinessDateKey,
  computeZReportFromOrders,
  mergeReportSummaries,
} from '@/lib/reports';
import type { PaymentMethod, KOTBatch } from '@/lib/printer/types';
import { checkRateLimit } from '@/lib/rateLimit';
import { calculateOpeningOffer } from '@/lib/promotion';
import { calculateBill, paiseToRupees, rupeesToPaise, validatePaymentSplit } from '@/lib/financial';
import { detectPaymentConflict } from '@/lib/offline/syncPolicy';
import { verifyTableQrToken } from '@/lib/qr/tableToken';
import { isQrReady, type QrReadinessRecord } from '@/lib/qr/readiness';
import { touchPosPresence } from '@/lib/waiterCall/waiterCallStore';

import { isMongoConfigured, getDatabaseStorageMetrics, getMongoDb } from '@/lib/db/mongodb';
import { createSessionToken, verifySessionToken } from '@/lib/session';
import {
  getMongoCategories,
  saveMongoCategories,
  getMongoItems,
  saveMongoItems,
  getMongoSettings,
  saveMongoSettings,
  getMongoActiveOrders,
  saveMongoActiveOrders,
  appendMongoOrdersHistory,
  getMongoArchivedOrders,
  getMongoDailyReportsStore,
  saveMongoDailyReportsStore,
  runMongoRetentionCheck,
  getMongoOrdersByDateFilter,
} from '@/lib/db/repository';
import { isElectronDesktop } from '@/lib/electronSqlite';
import {
  isServerSqliteAvailable,
  resolveSqliteDbPath,
  getSqliteTableSeats,
  peekNextInvoiceFromSqlite,
  getNextInvoiceFromSqlite,
  peekNextTakeawayTokenFromSqlite,
  getNextTakeawayTokenFromSqlite,
  getSqliteDailySales,
  saveSqliteDailySalesReport,
  getSqliteHistoricalZReports,
  getSqliteLastResetDate,
  setSqliteLastResetDate,
  getSqliteOrdersByDate,
  getSqliteAdminOrders,
  getSqliteActiveOrders,
  getSqliteArchivedOrders,
  getSqliteCatalog,
  saveSqliteCatalog,
  upsertRemoteOrdersIntoSqlite,
} from '@/lib/serverSqlite';

export type { DailyReportSummary, DailyReportsStore };

const execPromise = util.promisify(exec);
const execFilePromise = util.promisify(execFile);

/**
 * Returns the unique key prefix for this restaurant/project.
 * Safe fallback to 'shifa-hotel' so missing env does not crash the server in production.
 */
function getActiveOutletId(): string {
  return process.env.RESTAURANT_ID || 'shifa-hotel';
}

export async function getOutletId(): Promise<string> {
  return getActiveOutletId();
}

function getRedisPrefix(): string {
  return getActiveOutletId();
}

function isChennaiThalaOutlet(outletId?: string): boolean {
  const id = (outletId || getActiveOutletId()).toLowerCase();
  return id === 'chennai-thalappakattu' || id === 'chennai-thala' || id.includes('thalappakattu') || id.includes('chennai');
}

/**
 * Returns the effective path for reading and writing files.
 * On Vercel / AWS Lambda, process.cwd() is read-only, but os.tmpdir() is writable.
 * We seed the file from process.cwd() to os.tmpdir() on first read or write, ensuring
 * that writes persist across invocations on that runtime without throwing EROFS.
 */
function getEffectiveFilePath(targetPath: string, autoSeed: boolean = true): string {
  if (process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME) {
    const filename = path.basename(targetPath);
    const tmpPath = path.join(os.tmpdir(), filename);
    if (fsSync.existsSync(tmpPath)) {
      return tmpPath;
    }
    if (autoSeed && fsSync.existsSync(targetPath)) {
      try {
        const content = fsSync.readFileSync(targetPath);
        fsSync.writeFileSync(tmpPath, content);
        return tmpPath;
      } catch (e) {
        return targetPath;
      }
    }
    return tmpPath;
  }
  return targetPath;
}

function getOutletScopedFilePath(baseName: string): string {
  const outletId = getActiveOutletId();
  if (isChennaiThalaOutlet(outletId)) {
    const candidates = [
      path.join(process.cwd(), `${baseName}.Chennai-Thalappakattu.json`),
      path.join(process.cwd(), `${baseName}.chennai-thala.json`),
    ];
    for (const cand of candidates) {
      const eff = getEffectiveFilePath(cand, false);
      if (fsSync.existsSync(/*turbopackIgnore: true*/ eff) || fsSync.existsSync(/*turbopackIgnore: true*/ cand)) {
        return cand;
      }
    }
    return candidates[0];
  }

  if (outletId && outletId !== 'shifa-hotel') {
    const candidates = [
      path.join(process.cwd(), `${baseName}.${outletId}.json`),
      path.join(process.cwd(), `${baseName}.${outletId.toLowerCase()}.json`),
      path.join(process.cwd(), `${baseName}.${outletId.replace(/[^a-zA-Z0-9_-]/g, '_')}.json`),
    ];
    for (const cand of candidates) {
      const eff = getEffectiveFilePath(cand, false);
      if (fsSync.existsSync(/*turbopackIgnore: true*/ eff) || fsSync.existsSync(/*turbopackIgnore: true*/ cand)) {
        return cand;
      }
    }
  }
  return path.join(process.cwd(), `${baseName}.json`);
}

// Explicit static references for Next.js NFT output file tracing in AWS Lambda
const _TRACED_BUNDLED_JSONS = [
  path.join(process.cwd(), 'data.json'),
  path.join(process.cwd(), 'data.Chennai-Thalappakattu.json'),
  path.join(process.cwd(), 'data.chennai-thala.json'),
  path.join(process.cwd(), 'orders.json'),
  path.join(process.cwd(), 'orders.Chennai-Thalappakattu.json'),
  path.join(process.cwd(), 'orders.chennai-thala.json'),
  path.join(process.cwd(), 'daily_reports.json'),
  path.join(process.cwd(), 'daily_reports.Chennai-Thalappakattu.json'),
  path.join(process.cwd(), 'daily_reports.chennai-thala.json'),
];

const getDbPath = () => getOutletScopedFilePath('data');
const getOrdersDbPath = () => getOutletScopedFilePath('orders');
const getOrdersHistoryPath = () => getOutletScopedFilePath('orders_history');
const getDailyReportsPath = () => getOutletScopedFilePath('daily_reports');

// Initialize Redis connection
// We create the instance outside the function so it can be reused across invocations
const redis = process.env.REDIS_URL
  ? new Redis(process.env.REDIS_URL, {
    connectTimeout: 3000,
    commandTimeout: 3000,
    maxRetriesPerRequest: 2,
    enableReadyCheck: false,
    lazyConnect: false,
  })
  : null;

const lockStorage = new AsyncLocalStorage<Set<string>>();

// Enterprise mutex: serializes concurrent writes in-process, re-entrant per execution context,
// and supports distributed Redis locking in multi-instance deployments
class AsyncMutex {
  private queue: Promise<void> = Promise.resolve();
  private name: string;

  constructor(name: string = 'global') {
    this.name = name;
  }

  async runExclusive<T>(fn: () => Promise<T>, timeoutMs = 15000): Promise<T> {
    const heldLocks = lockStorage.getStore();
    if (heldLocks && heldLocks.has(this.name)) {
      // Re-entrant call from the same async execution context: execute directly without deadlocking
      return await fn();
    }

    let release: () => void;
    const next = new Promise<void>((resolve) => {
      release = resolve;
    });
    const wait = this.queue;
    this.queue = next;

    try {
      await wait;

      let timer: NodeJS.Timeout | null = null;
      const timeoutPromise = new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          reject(new Error(`AsyncMutex operation timed out after ${timeoutMs}ms`));
        }, timeoutMs);
      });

      const executeWithDistributedLock = async (): Promise<T> => {
        let redisLockId: string | null = null;
        const redisLockKey = `mutex_lock:${this.name}`;

        // If Redis is active, acquire distributed lock to coordinate across multi-node server instances
        if (redis) {
          const lockVal = `${Date.now()}-${crypto.randomBytes(8).toString('hex')}`;
          const acquireStart = Date.now();
          const lockTtlMs = Math.max(5000, timeoutMs);
          let acquiredLock = false;

          while (Date.now() - acquireStart < timeoutMs) {
            try {
              // SET resource lock_val NX PX ttl
              const acquired = await redis.set(redisLockKey, lockVal, 'PX', lockTtlMs, 'NX');
              if (acquired === 'OK') {
                redisLockId = lockVal;
                acquiredLock = true;
                break;
              }
            } catch (err) {
              console.warn('[RedisLock] Redis locking attempt failed, falling back to local lock:', err);
              acquiredLock = true;
              break;
            }
            await new Promise((r) => setTimeout(r, 50));
          }

          if (!acquiredLock) {
            throw new Error(`[AsyncMutex] Failed to acquire distributed lock for ${this.name} within ${timeoutMs}ms`);
          }
        }

        try {
          const nextHeld = new Set(heldLocks || []);
          nextHeld.add(this.name);
          return await lockStorage.run(nextHeld, () => fn());
        } finally {
          if (redis && redisLockId) {
            try {
              // Safe Lua script release: only delete if the lock value matches our lock ID
              const releaseScript = `
                if redis.call("get", KEYS[1]) == ARGV[1] then
                  return redis.call("del", KEYS[1])
                else
                  return 0
                end
              `;
              await redis.eval(releaseScript, 1, redisLockKey, redisLockId);
            } catch (err) {
              console.warn('[RedisLock] Redis lock release warning:', err);
            }
          }
        }
      };

      try {
        return await Promise.race([executeWithDistributedLock(), timeoutPromise]);
      } finally {
        if (timer) clearTimeout(timer);
      }
    } finally {
      release!();
    }
  }
}

const dbLock = new AsyncMutex('db');
const ordersLock = new AsyncMutex('orders');

/**
 * Atomically writes data to disk using temporary file + rename.
 * Guaranteed resilience on Windows NTFS against transient antivirus / file indexer locks.
 * Writes to writable /tmp storage on Vercel/AWS Lambda without throwing EROFS.
 */
async function atomicWriteFile(filePath: string, data: string | Buffer): Promise<void> {
  const target = getEffectiveFilePath(filePath, false);
  const dir = path.dirname(target);
  if (!fsSync.existsSync(dir)) {
    try {
      await fs.mkdir(dir, { recursive: true });
    } catch { }
  }

  const tempFile = path.join(dir, `.${path.basename(target)}.tmp-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`);
  try {
    await fs.writeFile(tempFile, data, 'utf-8');

    // Windows NTFS resilience: retry rename if file is momentarily held by indexer/antivirus
    let renamed = false;
    let lastErr: any = null;
    for (let attempt = 0; attempt < 5; attempt++) {
      try {
        await fs.rename(tempFile, target);
        renamed = true;
        break;
      } catch (err: any) {
        lastErr = err;
        if (err.code === 'EBUSY' || err.code === 'EPERM' || err.code === 'EACCES') {
          await new Promise((res) => setTimeout(res, 25 * Math.pow(2, attempt)));
        } else {
          throw err;
        }
      }
    }

    if (!renamed) {
      // Fallback direct write if rename consistently blocked on Windows
      await fs.writeFile(target, data, 'utf-8');
    }
  } catch (err: any) {
    if (err.code === 'EROFS' || err.code === 'EACCES' || err.code === 'EPERM') {
      console.warn(`[atomicWriteFile] Filesystem write skipped (${err.code}):`, target);
      return;
    }
    throw err;
  } finally {
    try {
      await fs.unlink(tempFile);
    } catch {
      // ignore cleanup error
    }
  }
}

async function writeOutletFiles(baseName: string, dataStr: string): Promise<void> {
  // Server JSON files are strictly append-only DATA LOGS (audit trail) — NEVER used for app read/write operations.
  appendDataLog(baseName, dataStr);
}

/**
 * Append-only JSONL audit/data logger.
 * Writes timestamped entries to logs/data-log-YYYY-MM-DD.jsonl for debugging and audit only.
 * Never read back by any operational query.
 */
function appendDataLog(channel: string, data: unknown): void {
  if (process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME) return;
  try {
    const dayKey = getBusinessDateKey();
    const logDir = path.join(process.cwd(), 'logs');
    if (!fsSync.existsSync(logDir)) {
      fsSync.mkdirSync(logDir, { recursive: true });
    }
    const logFile = path.join(logDir, `data-log-${dayKey}.jsonl`);
    const entry = JSON.stringify({
      ts: new Date().toISOString(),
      outletId: getActiveOutletId(),
      channel,
      bytes: typeof data === 'string' ? data.length : 0,
      payload: typeof data === 'string' ? undefined : data,
    }) + '\n';
    fs.appendFile(logFile, entry, 'utf-8').catch(() => {});
  } catch {
    // Audit logging must never block or fail POS operations
  }
}

/**
 * Security: Asserts that the request carries a cryptographically valid HMAC-SHA256 session token.
 * Throws an error to abort unauthorized Server Action invocations.
 */
export async function assertAdminSession(): Promise<boolean> {
  const cookieStore = await cookies();
  const sessionToken = cookieStore.get('admin_session')?.value;
  const isValid = await verifySessionToken(sessionToken);
  if (!isValid) {
    throw new Error('Unauthorized: Valid admin session required');
  }
  return true;
}

/**
 * Security: Safe boolean check for admin authorization without throwing.
 */
export async function isCurrentUserAdmin(): Promise<boolean> {
  try {
    const cookieStore = await cookies();
    const sessionToken = cookieStore.get('admin_session')?.value;
    return await verifySessionToken(sessionToken);
  } catch {
    return false;
  }
}

// Pre-built key helpers — call these inside any function that touches Redis
const dbKey = () => `${getRedisPrefix()}:restaurant_db`;
const loginKey = (ip: string) => `${getRedisPrefix()}:login_attempts:${ip}`;

const ordersKey = () => `${getRedisPrefix()}:orders_list`;
const latestOrderTimeKey = () => `${getRedisPrefix()}:latest_order_time`;

// In-memory cache for data.json with mtime validation (speeds up reads 10,000x)
interface DbCache {
  data: any;
  mtimeMs: number;
}
let dbMemoryCache: DbCache | null = null;

interface MongoDbCacheItem {
  data: any;
  cachedAt: number;
}
const mongoDbCache = new Map<string, MongoDbCacheItem>();
const mongoDbInFlight = new Map<string, Promise<any>>();
const MONGO_CACHE_TTL_MS = 60 * 1000; // 60s in-memory TTL
const popularItemsCache = new Map<string, { data: any[]; cachedAt: number }>();
const POPULAR_ITEMS_CACHE_TTL_MS = 60 * 1000; // 60s cache for QR menu popular dishes

async function invalidateCatalogCache(outletId?: string): Promise<void> {
  if (outletId) {
    mongoDbCache.delete(outletId);
    mongoDbInFlight.delete(outletId);
    popularItemsCache.delete(outletId);
  } else {
    mongoDbCache.clear();
    mongoDbInFlight.clear();
    popularItemsCache.clear();
  }
  if (redis) {
    try {
      await redis.del(dbKey());
    } catch {
      // Non-fatal Redis invalidation warning
    }
  }
}

async function getDb(): Promise<any> {
  const outletId = getActiveOutletId();
  if (isMongoConfigured()) {
    const cached = mongoDbCache.get(outletId);
    const now = Date.now();
    if (cached && now - cached.cachedAt < MONGO_CACHE_TTL_MS) {
      return cached.data;
    }
  }

  if (mongoDbInFlight.has(outletId)) {
    return await mongoDbInFlight.get(outletId)!;
  }

  const fetchPromise = (async () => {
    try {
      return await getDbCore(outletId);
    } finally {
      mongoDbInFlight.delete(outletId);
    }
  })();

  mongoDbInFlight.set(outletId, fetchPromise);
  return await fetchPromise;
}

async function getDbCore(outletId: string): Promise<any> {
  const isServerless = Boolean(process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME);
  const electronDbPath = getElectronSqliteDbPath();
  const localSqlitePath = !isServerless ? resolveSqliteDbPath() : '';
  const hasLocalSqliteFile = Boolean(localSqlitePath && fsSync.existsSync(localSqlitePath));

  // 1. Desktop Electron: SQLite is the primary authoritative database for catalog & settings
  if (electronDbPath && isServerSqliteAvailable(electronDbPath)) {
    const localCatalog = getSqliteCatalog(electronDbPath);
    if (localCatalog && (localCatalog.categories.length > 0 || localCatalog.items.length > 0)) {
      return localCatalog;
    }
  }

  // 2. Cloud / Customer QR Menu: Check Redis cache first for sub-5ms response
  if (redis) {
    try {
      const cachedRaw = await redis.get(dbKey());
      if (cachedRaw) {
        const parsed = JSON.parse(cachedRaw);
        if (Array.isArray(parsed?.items) && parsed.items.length > 0) {
          mongoDbCache.set(outletId, { data: parsed, cachedAt: Date.now() });
          if (hasLocalSqliteFile && isServerSqliteAvailable(localSqlitePath)) {
            try { saveSqliteCatalog(localSqlitePath, parsed); } catch { /* non-fatal */ }
          }
          return parsed;
        }
      }
    } catch {
      // Fall through to MongoDB Atlas
    }
  }

  // 3. MongoDB Atlas: Authoritative cloud menu / master data
  if (isMongoConfigured()) {
    try {
      const [categories, items, settings] = await Promise.all([
        getMongoCategories(outletId),
        getMongoItems(outletId),
        getMongoSettings(outletId),
      ]);
      if (categories !== null && items !== null) {
        let cleanSettings = settings || {};
        if (cleanSettings.restaurantName === 'Shifa Hotel' || cleanSettings.restaurantName === 'SHIFA HOTEL') {
          cleanSettings.restaurantName = 'Hotel Name';
        }
        const result = {
          categories,
          items,
          settings: cleanSettings,
        };
        mongoDbCache.set(outletId, { data: result, cachedAt: Date.now() });
        // Populate Redis cache (10-min TTL) for fast QR menu reads
        if (redis) {
          redis.set(dbKey(), JSON.stringify(result), 'EX', 600).catch(() => {});
        }
        // Seed local SQLite on desktop so future offline launches load instantaneously
        if (hasLocalSqliteFile && isServerSqliteAvailable(localSqlitePath)) {
          try { saveSqliteCatalog(localSqlitePath, result); } catch { /* non-fatal */ }
        }
        return result;
      }
    } catch (mongoErr) {
      console.warn('[MongoDB] getDb error:', (mongoErr as Error)?.message);
    }
  }

  // 4. Local SQLite fallback (handles standalone `next dev` launched outside Electron
  //    or temporary MongoDB/Redis outages when flowpos.sqlite3 already exists on disk)
  if (hasLocalSqliteFile && isServerSqliteAvailable(localSqlitePath)) {
    const localCatalog = getSqliteCatalog(localSqlitePath);
    if (localCatalog && (localCatalog.categories.length > 0 || localCatalog.items.length > 0)) {
      dbMemoryCache = { data: localCatalog, mtimeMs: Date.now() };
      return localCatalog;
    }
  }

  if (redis) {
    try {
      const rawData = await redis.get(dbKey());
      if (rawData) {
        const parsed = JSON.parse(rawData);
        if (electronDbPath && isServerSqliteAvailable(electronDbPath)) {
          try { saveSqliteCatalog(electronDbPath, parsed); } catch { /* non-fatal */ }
        }
        return parsed;
      }
    } catch (error) {
      console.error('Redis Error in getDb:', error);
    }
  }

  if (dbMemoryCache) return dbMemoryCache.data;

  // Fresh install safe default — DO NOT permanently cache empty fallback so subsequent loads pick up restored data
  return {
    categories: [],
    items: [],
    settings: {
      restaurantName: 'FlowPOS',
      currency: '₹',
      tablesCount: 20,
      isOrderingEnabled: true,
      enableGst: false,
      enableServiceCharge: false,
    },
  };
}

async function saveDb(data: any, changedSlice?: 'categories' | 'items' | 'settings'): Promise<void> {
  const outletId = getActiveOutletId();
  if (isMongoConfigured()) {
    try {
      if (changedSlice === 'settings') {
        if (data.settings) await saveMongoSettings(outletId, data.settings);
      } else if (changedSlice === 'items') {
        if (data.items) await saveMongoItems(outletId, data.items);
      } else if (changedSlice === 'categories') {
        if (data.categories) await saveMongoCategories(outletId, data.categories);
      } else {
        await Promise.all([
          data.categories ? saveMongoCategories(outletId, data.categories) : Promise.resolve(true),
          data.items ? saveMongoItems(outletId, data.items) : Promise.resolve(true),
          data.settings ? saveMongoSettings(outletId, data.settings) : Promise.resolve(true),
        ]);
      }
    } catch (mongoErr) {
      console.warn('[MongoDB] saveDb error:', (mongoErr as Error)?.message);
    }
  }

  const electronDbPath = getElectronSqliteDbPath();
  if (electronDbPath && isServerSqliteAvailable(electronDbPath)) {
    try {
      saveSqliteCatalog(electronDbPath, {
        ...(changedSlice === 'categories' || !changedSlice ? { categories: data.categories } : {}),
        ...(changedSlice === 'items' || !changedSlice ? { items: data.items } : {}),
        ...(changedSlice === 'settings' || !changedSlice ? { settings: data.settings } : {}),
      });
    } catch (sqlErr) {
      console.warn('[SQLite] saveDb error:', (sqlErr as Error)?.message);
    }
  }

  invalidateCatalogCache(outletId);
  dbMemoryCache = { data, mtimeMs: Date.now() };
  appendDataLog('catalog_save', { slice: changedSlice || 'all' });

  if (!redis) {
    catalogVersion = Date.now();
    return;
  }

  try {
    await redis.set(dbKey(), JSON.stringify(data));
    catalogVersion = Date.now();
  } catch (error) {
    console.error("Redis Error in saveDb:", error);
    throw new Error("Failed to save to Redis.");
  }
}

let catalogVersion = Date.now();

export async function getCatalogVersion(): Promise<{ version: number; businessDate: string }> {
  return {
    version: catalogVersion,
    businessDate: getBusinessDateKey(),
  };
}

async function notifyCatalogUpdated(): Promise<void> {
  catalogVersion = Date.now();
  invalidateCatalogCache();
}

export async function getCategories() {
  const db = (await getDb()) || {};
  return Array.isArray(db.categories) ? db.categories : [];
}

export async function getItems() {
  const db = (await getDb()) || {};
  return Array.isArray(db.items) ? db.items : [];
}

export async function getPopularItems(limit = 10): Promise<any[]> {
  const outletId = getActiveOutletId();
  const safeLimit = Math.min(10, Math.max(1, limit));
  const cached = popularItemsCache.get(outletId);
  if (cached && Date.now() - cached.cachedAt < POPULAR_ITEMS_CACHE_TTL_MS) {
    return cached.data.slice(0, safeLimit);
  }

  const db = await getDb();
  const items = Array.isArray(db?.items) ? db.items.filter((i: any) => i.status === 'Available') : [];

  // Tally sales from recent orders without forcing shift-check overhead on customer menu renders
  const counts: { [name: string]: number } = {};
  try {
    const orders = await getOrdersInternal(true, true);
    if (Array.isArray(orders)) {
      orders.forEach((o: any) => {
        if (o && o.status !== 'Cancelled' && Array.isArray(o.items)) {
          o.items.forEach((it: any) => {
            const n = String(it.name || '').trim().toLowerCase();
            counts[n] = (counts[n] || 0) + (Number(it.quantity) || 1);
          });
        }
      });
    }
  } catch {
    // Non-critical
  }

  // Score each item:
  // 1. Explicitly pinned as popular (isPopular: true): +500
  // 2. Sales volume: +10 per order quantity
  // 3. Today's special: +50
  // 4. Has image: +20
  const scored = items.map((it: any) => {
    const n = String(it.name || '').trim().toLowerCase();
    const orderCount = counts[n] || 0;
    let score = orderCount * 10;
    if (it.isPopular) score += 500;
    if (it.isSpecial) score += 50;
    if (it.image) score += 20;
    return { item: it, score, orderCount };
  });

  scored.sort((a: any, b: any) => b.score - a.score);
  const topItems = scored.slice(0, 10).map((s: any) => s.item);
  popularItemsCache.set(outletId, { data: topItems, cachedAt: Date.now() });
  return topItems.slice(0, safeLimit);
}

export async function getSettings() {
  const db = (await getDb()) || {};
  let settings = db?.settings || {};
  if (!settings.restaurantName) {
    settings = { ...settings, restaurantName: 'FlowPOS' };
  }
  if (redis) {
    try {
      const redisVisitors = await redis.get(`${getRedisPrefix()}:visitors`);
      if (redisVisitors) {
        settings = {
          ...settings,
          visitors: parseInt(redisVisitors, 10) || settings.visitors || 0,
        };
      }
    } catch {
      // ignore redis error
    }
  }

  // Security: Protect staff PIN from public leakage unless authenticated as admin
  const isAdmin = await isCurrentUserAdmin();
  if (!isAdmin && settings?.loyalty?.staffPin) {
    const sanitizedLoyalty = { ...settings.loyalty };
    delete sanitizedLoyalty.staffPin;
    settings = { ...settings, loyalty: sanitizedLoyalty };
  }

  return settings;
}

export async function getLoyaltySettings() {
  const db = await getDb();
  const loyalty = db.settings?.loyalty ? { ...db.settings.loyalty } : { enabled: false };
  // Security: Never serialize staff PIN to public client browser
  delete loyalty.staffPin;
  return { ...loyalty, social: db.settings?.social };
}

export async function verifyLoyaltyStaffPin(pin: string): Promise<{ success: boolean; error?: string }> {
  try {
    const headersList = await headers();
    const rawIp =
      headersList.get('cf-connecting-ip') ||
      headersList.get('x-real-ip') ||
      headersList.get('x-forwarded-for')?.split(',')[0].trim() ||
      '127.0.0.1';

    // Rate limit: max 5 PIN attempts per 10 minutes
    const rl = checkRateLimit(`loyalty_pin:${rawIp}`, 5, 600);
    if (!rl.success) {
      return { success: false, error: `Too many PIN attempts. Please wait ${rl.resetSeconds} seconds before trying again.` };
    }

    const cleanPin = String(pin || '').trim();
    if (!cleanPin) {
      return { success: false, error: 'PIN is required' };
    }

    const db = await getDb();
    const correctPin = String(db.settings?.loyalty?.staffPin || '1234').trim();

    const bufA = Buffer.from(cleanPin);
    const bufB = Buffer.from(correctPin);
    if (bufA.length !== bufB.length || !crypto.timingSafeEqual(bufA, bufB)) {
      return { success: false, error: 'Incorrect PIN. Please ask staff.' };
    }

    return { success: true };
  } catch (err: any) {
    return { success: false, error: 'Verification failed' };
  }
}

// Debounced visitor tracking batcher to avoid rewriting data.json on every guest visit
let pendingVisitorCount = 0;
let visitorFlushTimer: NodeJS.Timeout | null = null;

async function flushVisitorCount(): Promise<void> {
  if (pendingVisitorCount <= 0) return;
  const countToAdd = pendingVisitorCount;
  pendingVisitorCount = 0;

  try {
    if (redis) {
      await redis.incrby(`${getRedisPrefix()}:visitors`, countToAdd);
      return;
    }

    await dbLock.runExclusive(async () => {
      const db = await getDb();
      if (!db.settings) db.settings = {};
      db.settings.visitors = (db.settings.visitors || 0) + countToAdd;
      await saveDb(db, 'settings');
    });
  } catch (err) {
    console.error('Error flushing visitor count:', err);
    pendingVisitorCount += countToAdd;
  }
}

export async function trackVisitor() {
  try {
    const cookieStore = await cookies();
    const hasVisited = cookieStore.get('has_visited');
    if (hasVisited) return;

    cookieStore.set('has_visited', 'true', { maxAge: 60 * 60 * 24, path: '/' });

    if (redis) {
      await redis.incr(`${getRedisPrefix()}:visitors`);
      return;
    }

    // In local mode, buffer increments and update memory cache immediately
    pendingVisitorCount++;
    if (dbMemoryCache?.data?.settings) {
      dbMemoryCache.data.settings.visitors = (dbMemoryCache.data.settings.visitors || 0) + 1;
    }

    if (!visitorFlushTimer) {
      visitorFlushTimer = setTimeout(() => {
        visitorFlushTimer = null;
        flushVisitorCount().catch(() => { });
      }, 10000);
    } else if (pendingVisitorCount >= 20) {
      clearTimeout(visitorFlushTimer);
      visitorFlushTimer = null;
      flushVisitorCount().catch(() => { });
    }
  } catch (err) {
    // Non-critical telemetry never throws to caller
    console.error('Visitor tracking error:', err);
  }
}

export async function addCategory(name: string) {
  await assertAdminSession();
  await dbLock.runExclusive(async () => {
    const db = await getDb();
    if (!db.categories) db.categories = [];
    const numericIds = db.categories
      .map((c: any) => Number(c.id))
      .filter((n: number) => !isNaN(n) && Number.isFinite(n));
    const newId = numericIds.length > 0 ? Math.max(...numericIds) + 1 : 1;
    const newCat = { id: newId, name: String(name || '').trim(), status: 'Active' };
    db.categories.push(newCat);
    await saveDb(db, 'categories');
  });
  revalidatePath('/');
  revalidatePath('/menu');
  revalidatePath('/admin');
  revalidatePath('/admin/categories');
  revalidatePath('/admin/pos');
}

export async function deleteCategory(id: number | string) {
  await assertAdminSession();
  await dbLock.runExclusive(async () => {
    const db = await getDb();
    if (db.categories) {
      const numId = Number(id);
      const hasValidNum = !isNaN(numId) && Number.isFinite(numId);
      db.categories = db.categories.filter((c: any) => {
        const isMatch = (hasValidNum && Number(c.id) === numId) || String(c.id) === String(id);
        return !isMatch;
      });
      await saveDb(db, 'categories');
    }
  });
  revalidatePath('/');
  revalidatePath('/menu');
  revalidatePath('/admin');
  revalidatePath('/admin/categories');
  revalidatePath('/admin/pos');
}

export async function updateCategory(id: number | string, data: any) {
  await assertAdminSession();
  await dbLock.runExclusive(async () => {
    const db = await getDb();
    if (db.categories) {
      const numId = Number(id);
      const hasValidNum = !isNaN(numId) && Number.isFinite(numId);
      db.categories = db.categories.map((c: any) => {
        const isMatch = (hasValidNum && Number(c.id) === numId) || String(c.id) === String(id);
        return isMatch ? { ...c, ...data, id: c.id } : c;
      });
      await saveDb(db, 'categories');
    }
  });
  revalidatePath('/');
  revalidatePath('/menu');
  revalidatePath('/admin');
  revalidatePath('/admin/categories');
  revalidatePath('/admin/pos');
}

export async function reorderCategories(orderedIds: number[]) {
  await assertAdminSession();
  await dbLock.runExclusive(async () => {
    const db = await getDb();
    if (!db.categories) return;
    const sortedCategories = [];

    // Sort according to orderedIds
    for (const id of orderedIds) {
      const cat = db.categories.find((c: any) => Number(c.id) === Number(id));
      if (cat) sortedCategories.push(cat);
    }

    // Append any categories that weren't in the orderedIds list just in case
    for (const cat of db.categories) {
      if (!orderedIds.includes(Number(cat.id))) sortedCategories.push(cat);
    }

    db.categories = sortedCategories;
    await saveDb(db, 'categories');
  });
  revalidatePath('/');
  revalidatePath('/menu');
  revalidatePath('/admin');
  revalidatePath('/admin/categories');
  revalidatePath('/admin/pos');
}

function generateDishInitialsCode(name: string): string {
  let str = (name || '').trim();
  const halfMatch = /\(Half\)/i.test(str);
  const personMatch = str.match(/\((\d+)\s*Persons?\)/i);
  const khuskaMatch = /\(Khuska\)/i.test(str);
  str = str.replace(/\(.*?\)/g, '').trim();
  str = str.replace(/[^a-zA-Z0-9\s\-]/g, ' ');
  const words = str.split(/[\s\-]+/).filter(Boolean);
  const codeParts = words.map(w => {
    if (/^\d+$/.test(w)) return w;
    const digitMatch = w.match(/^(\d+)(.*)/);
    if (digitMatch) {
      return digitMatch[1] + (digitMatch[2] ? digitMatch[2][0].toLowerCase() : '');
    }
    return w[0].toLowerCase();
  });
  let code = codeParts.join('');
  if (personMatch) {
    code += personMatch[1];
  } else if (halfMatch) {
    code += 'h';
  } else if (khuskaMatch) {
    code += 'k';
  }
  return code || String(name).slice(0, 3).toLowerCase();
}

export async function addItem(itemData: any) {
  await assertAdminSession();
  await dbLock.runExclusive(async () => {
    const db = await getDb();
    if (!db.items) db.items = [];
    const numericIds = db.items
      .map((i: any) => Number(i.id))
      .filter((n: number) => !isNaN(n) && Number.isFinite(n));
    const newId = numericIds.length > 0 ? Math.max(...numericIds) + 1 : 1;
    const nextCode = itemData.code?.trim() || generateDishInitialsCode(itemData.name) || String(newId);
    const newItem = { id: newId, ...itemData, code: nextCode };
    db.items.push(newItem);
    await saveDb(db, 'items');
  });
  revalidatePath('/');
  revalidatePath('/menu');
  revalidatePath('/admin');
  revalidatePath('/admin/menu-items');
  revalidatePath('/admin/pos');
}

export async function updateMenuItem(id: number | string, itemData: any) {
  await assertAdminSession();
  try {
    await dbLock.runExclusive(async () => {
      const db = await getDb();
      if (db.items) {
        const numId = Number(id);
        const hasValidNum = !isNaN(numId) && Number.isFinite(numId);
        let found = false;
        db.items = db.items.map((i: any) => {
          const isMatch = (hasValidNum && Number(i.id) === numId) || String(i.id) === String(id);
          if (isMatch) {
            found = true;
            return { ...i, ...itemData, id: i.id, code: itemData.code !== undefined ? (String(itemData.code).trim() || i.code) : i.code };
          }
          return i;
        });

        // Resilient fallback: match by name if ID was modified or mismatch
        if (!found && itemData?.name) {
          const targetName = String(itemData.name).trim().toLowerCase();
          db.items = db.items.map((i: any) => {
            if (String(i.name || '').trim().toLowerCase() === targetName) {
              found = true;
              return { ...i, ...itemData, id: i.id, code: itemData.code !== undefined ? (String(itemData.code).trim() || i.code) : i.code };
            }
            return i;
          });
        }

        await saveDb(db, 'items');
      }
    });
    revalidatePath('/');
    revalidatePath('/menu');
    revalidatePath('/admin');
    revalidatePath('/admin/menu-items');
    revalidatePath('/admin/pos');
  } catch (error: any) {
    console.error("Error in updateMenuItem:", error);
    throw new Error("Failed to update item on the server.");
  }
}

export async function deleteItem(id: number | string) {
  await assertAdminSession();
  await dbLock.runExclusive(async () => {
    const db = await getDb();
    if (db.items) {
      const numId = Number(id);
      const hasValidNum = !isNaN(numId) && Number.isFinite(numId);
      db.items = db.items.filter((i: any) => {
        const isMatch = (hasValidNum && Number(i.id) === numId) || String(i.id) === String(id);
        return !isMatch;
      });
      await saveDb(db, 'items');
    }
  });
  revalidatePath('/');
  revalidatePath('/menu');
  revalidatePath('/admin');
  revalidatePath('/admin/menu-items');
  revalidatePath('/admin/pos');
}

export async function updateSettings(settingsData: any) {
  await assertAdminSession();
  await dbLock.runExclusive(async () => {
    const db = await getDb();
    db.settings = { ...db.settings, ...settingsData };
    await saveDb(db, 'settings');
  });
  revalidatePath('/');
  revalidatePath('/menu');
  revalidatePath('/admin');
  revalidatePath('/admin/settings');
  revalidatePath('/admin/pos');
  revalidatePath('/loyalty');
}

export async function verifyMaintenancePassword(password: string): Promise<{ success: boolean; error?: string }> {
  try {
    const headersList = await headers();
    const rawIp =
      headersList.get('cf-connecting-ip') ||
      headersList.get('x-real-ip') ||
      headersList.get('x-forwarded-for')?.split(',')[0].trim() ||
      '127.0.0.1';

    const rl = checkRateLimit(`maint_pw:${rawIp}`, 5, 900);
    if (!rl.success) {
      return { success: false, error: `Too many password attempts. Please try again in ${rl.resetSeconds} seconds.` };
    }

    const envPass = process.env.MAINTENANCE_PASSWORD;
    if (!envPass || !password) {
      return { success: false, error: 'Invalid maintenance password' };
    }

    const bufA = Buffer.from(String(password).trim());
    const bufB = Buffer.from(String(envPass).trim());
    if (bufA.length !== bufB.length || !crypto.timingSafeEqual(bufA, bufB)) {
      return { success: false, error: 'Invalid maintenance password' };
    }
    return { success: true };
  } catch (err: any) {
    return { success: false, error: 'Verification failed' };
  }
}

export async function toggleMaintenanceMode(password: string, status: boolean) {
  const verified = await verifyMaintenancePassword(password);
  if (!verified.success) {
    return { success: false, error: verified.error || 'Invalid maintenance password' };
  }

  const db = await getDb();
  if (!db.settings) db.settings = {};
  db.settings.isMaintenanceMode = status;
  await saveDb(db, 'settings');

  revalidatePath('/');
  revalidatePath('/menu');
  return { success: true, dbPersisted: true };
}

export async function uploadImage(formData: FormData) {
  await assertAdminSession();

  const file = formData.get('file') as File | null;
  if (!file) {
    throw new Error('No file uploaded');
  }

  // Max 5MB file size limit for production safety
  const MAX_SIZE = 5 * 1024 * 1024;
  if (file.size > MAX_SIZE) {
    throw new Error('File size exceeds the 5MB limit');
  }

  // Whitelist safe image MIME types to prevent malicious uploads
  const allowedTypes = ['image/jpeg', 'image/png', 'image/webp', 'image/avif'];
  if (!allowedTypes.includes(file.type)) {
    throw new Error('Invalid file format. Only JPEG, PNG, WEBP, and AVIF images are permitted.');
  }

  const bytes = await file.arrayBuffer();
  let buffer: Buffer = Buffer.from(bytes);

  // Sanitize and optimize image via Sharp: strips EXIF/polyglot data, re-encodes to webp, caps dimensions
  try {
    const { default: sharp } = await import('sharp');
    const optimized = await sharp(buffer)
      .resize(1600, 1600, { fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 85 })
      .toBuffer();
    buffer = Buffer.from(optimized);
  } catch (sharpErr) {
    console.warn('Sharp image optimization fallback:', sharpErr);
  }

  if (process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME) {
    return `data:image/webp;base64,${buffer.toString('base64')}`;
  }

  const filename = `${Date.now()}-${crypto.randomBytes(6).toString('hex')}.webp`;
  const uploadDir = path.join(process.cwd(), 'public', 'uploads');

  try {
    await fs.mkdir(uploadDir, { recursive: true });
    const filepath = path.join(uploadDir, filename);
    await atomicWriteFile(filepath, buffer);
    return `/uploads/${filename}`;
  } catch (diskErr: any) {
    // Graceful fallback for serverless read-only filesystems (Vercel/AWS Lambda EROFS)
    if (diskErr.code === 'EROFS' || diskErr.code === 'EACCES' || diskErr.code === 'EPERM') {
      console.warn('Serverless read-only filesystem detected. Storing sanitized image as data URI.');
      return `data:image/webp;base64,${buffer.toString('base64')}`;
    }
    throw diskErr;
  }
}

const failedAttempts = new Map<string, { count: number, timestamp: number }>();
const MAX_ATTEMPTS = 5;
const LOCKOUT_MS = 15 * 60 * 1000; // 15 minutes

export async function loginAdmin(user: string, pass: string) {
  const headersList = await headers();
  const rawIp =
    headersList.get('cf-connecting-ip') ||
    headersList.get('x-real-ip') ||
    headersList.get('x-forwarded-for')?.split(',')[0].trim() ||
    '127.0.0.1';
  const ip = rawIp.trim();
  const cleanUser = String(user || '').trim().toLowerCase();
  const rateLimitKey = `${cleanUser}_${ip}`;

  const cleanInputUser = String(user || '').trim().toLowerCase();
  const cleanInputPass = String(pass || '').trim();

  if (!cleanInputUser || !cleanInputPass) {
    return { success: false, error: 'Username and password are required' };
  }

  const envUser = String(process.env.ADMIN_USER || '').trim();
  const envPass = String(process.env.ADMIN_PASS || '').trim();

  let isAuthenticated = false;
  let authenticatedRole: 'admin' | 'staff' = 'admin';

  if (envUser && envPass) {
    const userBufA = Buffer.from(cleanInputUser.toLowerCase());
    const userBufB = Buffer.from(envUser.toLowerCase());
    const passBufA = Buffer.from(cleanInputPass);
    const passBufB = Buffer.from(envPass);

    const isUserMatch = userBufA.length === userBufB.length && crypto.timingSafeEqual(userBufA, userBufB);
    const isPassMatch = passBufA.length === passBufB.length && crypto.timingSafeEqual(passBufA, passBufB);
    if (isUserMatch && isPassMatch) {
      isAuthenticated = true;
      authenticatedRole = 'admin';
      try {
        const { provisionOfflineCredential } = await import('@/lib/serverSqlite');
        provisionOfflineCredential(cleanInputUser, cleanInputPass, 'admin');
      } catch {
        // Non-fatal offline provisioning
      }
    }
  }

  // Fallback to SQLite local_auth_users (supports offline Electron mode AND staff accounts)
  if (!isAuthenticated) {
    try {
      const { verifyOfflineCredential } = await import('@/lib/serverSqlite');
      const offlineCheck = verifyOfflineCredential(cleanInputUser, cleanInputPass);
      if (offlineCheck.ok) {
        isAuthenticated = true;
        authenticatedRole = offlineCheck.role === 'staff' ? 'staff' : 'admin';
      } else if (offlineCheck.reason === 'offline_grace_expired') {
        return { success: false, error: 'Offline session grace period expired. Connect to internet to revalidate.' };
      } else if (offlineCheck.reason === 'revoked') {
        return { success: false, error: 'Staff account has been revoked.' };
      } else if (!envUser && offlineCheck.reason === 'not_provisioned') {
        // Fresh Electron terminal: verify once against cloud server when online, then provision SQLite
        const cloudOrigin = (
          process.env.CLOUD_POS_URL ||
          process.env.NEXT_PUBLIC_APP_URL ||
          'https://chennai-thala.vercel.app'
        ).replace(/\/$/, '');
        try {
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), 7000);
          const verifyRes = await fetch(`${cloudOrigin}/api/auth/verify-terminal`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ username: cleanInputUser, password: cleanInputPass }),
            signal: controller.signal,
            cache: 'no-store',
          });
          clearTimeout(timer);
          if (verifyRes.ok) {
            const vData = await verifyRes.json().catch(() => ({}));
            if (vData?.ok) {
              const { provisionOfflineCredential } = await import('@/lib/serverSqlite');
              const role = vData.role === 'staff' ? 'staff' : 'admin';
              provisionOfflineCredential(cleanInputUser, cleanInputPass, role);
              isAuthenticated = true;
              authenticatedRole = role;
            }
          } else if (verifyRes.status === 401) {
            return { success: false, error: 'Invalid username or password' };
          }
        } catch {
          // Network unreachable on first-ever login
        }
        if (!isAuthenticated) {
          return { success: false, error: 'Offline login not provisioned on this terminal yet. Connect once to provision.' };
        }
      }
    } catch {
      if (!envUser || !envPass) {
        return { success: false, error: 'Server authentication is not configured' };
      }
    }
  }

  if (isAuthenticated) {
    if (redis) {
      try {
        await redis.del(loginKey(rateLimitKey));
      } catch {
        failedAttempts.delete(rateLimitKey);
      }
    } else {
      failedAttempts.delete(rateLimitKey);
    }

    try {
      const sessionToken = await createSessionToken(authenticatedRole);
      (await cookies()).set('admin_session', sessionToken, {
        httpOnly: true,
        secure: process.env.NODE_ENV === 'production' && !process.env.FLOWPOS_DESKTOP,
        sameSite: 'lax',
        maxAge: 60 * 60 * 8, // 8-hour shift
        path: '/',
      });
    } catch (error) {
      console.error('Unable to establish the admin login session:', error);
      return {
        success: false,
        error: 'Secure login could not be established. Please contact the administrator to check the server authentication configuration.',
      };
    }
    return { success: true, expiresAt: Date.now() + 8 * 60 * 60 * 1000 };
  }

  // Rate limiting for invalid attempts
  if (redis) {
    try {
      const attempts = await redis.get(loginKey(rateLimitKey));
      if (attempts && parseInt(attempts) >= MAX_ATTEMPTS) {
        return { success: false, error: 'Too many login attempts. Please try again later.' };
      }
    } catch {
      const record = failedAttempts.get(rateLimitKey);
      if (record) {
        if (Date.now() - record.timestamp < LOCKOUT_MS && record.count >= MAX_ATTEMPTS) {
          return { success: false, error: 'Too many login attempts. Please try again later.' };
        }
        if (Date.now() - record.timestamp >= LOCKOUT_MS) failedAttempts.delete(rateLimitKey);
      }
    }
  } else {
    const record = failedAttempts.get(rateLimitKey);
    if (record) {
      if (Date.now() - record.timestamp < LOCKOUT_MS) {
        if (record.count >= MAX_ATTEMPTS) {
          return { success: false, error: 'Too many login attempts. Please try again later.' };
        }
      } else {
        failedAttempts.delete(rateLimitKey);
      }
    }
  }

  if (redis) {
    try {
      const current = await redis.incr(loginKey(rateLimitKey));
      if (current === 1) {
        await redis.expire(loginKey(rateLimitKey), 15 * 60);
      }
    } catch {
      const record = failedAttempts.get(rateLimitKey) || { count: 0, timestamp: Date.now() };
      record.count += 1;
      record.timestamp = Date.now();
      failedAttempts.set(rateLimitKey, record);
    }
  } else {
    const record = failedAttempts.get(rateLimitKey) || { count: 0, timestamp: Date.now() };
    record.count += 1;
    record.timestamp = Date.now();
    failedAttempts.set(rateLimitKey, record);
  }

  return { success: false, error: 'Invalid credentials' };
}

export async function logoutAdmin() {
  const cookieStore = await cookies();
  cookieStore.set('admin_session', '', {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    maxAge: 0,
    expires: new Date(0),
    path: '/',
  });
  cookieStore.delete('admin_session');
  return { success: true };
}

export async function checkSessionStatus(): Promise<{ valid: boolean; remainingMs?: number }> {
  try {
    const cookieStore = await cookies();
    const sessionToken = cookieStore.get('admin_session')?.value;
    if (!sessionToken) {
      return { valid: false };
    }
    const isValid = await verifySessionToken(sessionToken);
    if (!isValid) {
      return { valid: false };
    }
    const timestampStr = sessionToken.split('.')[0];
    const timestamp = parseInt(timestampStr, 10);
    const elapsed = Date.now() - timestamp;
    const remainingMs = Math.max(0, 8 * 60 * 60 * 1000 - elapsed);
    return { valid: true, remainingMs };
  } catch {
    return { valid: false };
  }
}

// ==========================================
// NEW ORDER SYSTEM (SCALABLE)
// ==========================================

// In-memory cache for orders.json with O(1) Map indexing & precomputed badge counts
interface BadgeCounts {
  pendingCount: number;
  newCount: number;
  totalCount: number;
  count: number;
}

interface OrdersCache {
  orders: any[];
  ordersById: Map<string, any>;
  mtimeMs: number;
  badgeCounts: BadgeCounts;
  businessDateKey?: string;
  isFiltered?: boolean;
}
let ordersMemoryCache: OrdersCache | null = null;
const ordersInFlightPromises = new Map<string, Promise<any[]>>();

function computeBadgeCounts(orders: any[]): BadgeCounts {
  let pending = 0;
  let newCount = 0;
  for (let i = 0; i < orders.length; i++) {
    const s = orders[i]?.status;
    if (s === 'New') {
      newCount++;
      pending++;
    } else if (s === 'Preparing') {
      pending++;
    }
  }
  return {
    pendingCount: pending,
    newCount,
    totalCount: orders.length,
    count: pending > 0 ? pending : newCount,
  };
}

let lastShiftCheckMs = 0;
async function maybeCheckAutoResetShift(): Promise<void> {
  const now = Date.now();
  if (now - lastShiftCheckMs > 5 * 60 * 1000) {
    lastShiftCheckMs = now;
    try {
      await checkAndAutoResetShiftCore();
    } catch (err) {
      console.error('Error during auto shift reset check:', err);
    }
  }
}

async function getOrdersInternal(skipShiftCheck = false, filterCurrentDay = true, forceRefresh = false): Promise<any[]> {
  if (!skipShiftCheck) {
    await maybeCheckAutoResetShift();
  }

  const currentBusinessDate = getBusinessDateKey();
  const outletId = getActiveOutletId();

  const isLiveOrderForToday = (o: any) => {
    if (!o) return false;
    const orderDate = o.businessDateKey || getBusinessDateKey(o.createdAt || Date.now());
    if (orderDate === currentBusinessDate) return true;
    // Also include any active unsettled dining tables currently seated
    const s = String(o.status || '').toLowerCase().trim();
    return !o.isSettled && s !== 'cancelled' && s !== 'completed';
  };

  const electronDbPathForCache = getElectronSqliteDbPath();
  const useDirectElectronSqlite = Boolean(electronDbPathForCache && isServerSqliteAvailable(electronDbPathForCache));

  const now = Date.now();
  // High-traffic in-memory acceleration (TTL 6000ms):
  // Skip memory cache on Electron desktop because IPC/worker writes update SQLite directly
  // without invalidating Next.js server memory cache.
  if (!forceRefresh && !useDirectElectronSqlite) {
    if (
      ordersMemoryCache &&
      now - ordersMemoryCache.mtimeMs < 6000 &&
      ordersMemoryCache.businessDateKey === currentBusinessDate &&
      ordersMemoryCache.isFiltered === filterCurrentDay
    ) {
      return ordersMemoryCache.orders;
    }
  }

  const inFlightKey = `${outletId}:${currentBusinessDate}:${filterCurrentDay}`;
  const existingPromise = ordersInFlightPromises.get(inFlightKey);
  if (existingPromise) {
    return await existingPromise;
  }

  const loadPromise = (async (): Promise<any[]> => {
    const electronDbPath = electronDbPathForCache;
    // Desktop Electron: SQLite is the authoritative operational source for orders & kitchen
    if (useDirectElectronSqlite && electronDbPath) {
      try {
        const filtered = filterCurrentDay
          ? getSqliteAdminOrders(electronDbPath, { dateRange: 'today', limit: 1500 })
          : getSqliteActiveOrders(electronDbPath, 1500, true);
        const ordersById = new Map<string, any>();
        filtered.forEach((o) => {
          if (o?.id) ordersById.set(o.id, o);
        });
        ordersMemoryCache = {
          orders: filtered,
          ordersById,
          mtimeMs: Date.now(),
          badgeCounts: computeBadgeCounts(filtered),
          businessDateKey: currentBusinessDate,
          isFiltered: filterCurrentDay,
        };
        return filtered;
      } catch (err) {
        console.warn('[SQLite] getOrdersInternal read error:', (err as Error)?.message);
      }
    }

    if (isMongoConfigured()) {
      try {
        const mongoOrders = await getMongoActiveOrders(outletId, {
          filterDate: currentBusinessDate,
          includeAllDates: !filterCurrentDay,
        });
        if (mongoOrders !== null) {
          const ordersById = new Map<string, any>();
          mongoOrders.forEach((o) => {
            if (o?.id) ordersById.set(o.id, o);
          });
          ordersMemoryCache = {
            orders: mongoOrders,
            ordersById,
            mtimeMs: Date.now(),
            badgeCounts: computeBadgeCounts(mongoOrders),
            businessDateKey: currentBusinessDate,
            isFiltered: filterCurrentDay,
          };
          return mongoOrders;
        }
      } catch (err) {
        console.warn('[MongoDB] getOrders fallback to cache:', (err as Error)?.message);
        if (ordersMemoryCache) {
          return filterCurrentDay ? ordersMemoryCache.orders.filter(isLiveOrderForToday) : ordersMemoryCache.orders;
        }
      }
    }

    if (redis) {
      try {
        const ordersData = await redis.lrange(ordersKey(), 0, -1);
        const allOrders = ordersData.map((o) => JSON.parse(o));
        const filtered = filterCurrentDay ? allOrders.filter(isLiveOrderForToday) : allOrders;
        const ordersById = new Map<string, any>();
        filtered.forEach((o) => {
          if (o?.id) ordersById.set(o.id, o);
        });
        ordersMemoryCache = {
          orders: filtered,
          ordersById,
          mtimeMs: Date.now(),
          badgeCounts: computeBadgeCounts(filtered),
          businessDateKey: currentBusinessDate,
          isFiltered: filterCurrentDay,
        };
        return filtered;
      } catch (err) {
        console.error('Redis error in getOrders, falling back to cache:', err);
        if (ordersMemoryCache) {
          return filterCurrentDay ? ordersMemoryCache.orders.filter(isLiveOrderForToday) : ordersMemoryCache.orders;
        }
        return [];
      }
    }

    // No operational reads from JSON files (JSON files are strictly append-only logs).
    return ordersMemoryCache?.orders || [];
  })();

  ordersInFlightPromises.set(inFlightKey, loadPromise);
  try {
    return await loadPromise;
  } finally {
    ordersInFlightPromises.delete(inFlightKey);
  }
}

/**
 * Public Server Action for fetching active live orders.
 * Strictly requires verified admin session.
 * Filters by current business date to show only current day's live orders in the UI.
 */
export async function getOrders(skipShiftCheck = false): Promise<any[]> {
  await assertAdminSession();
  touchPosPresence(getActiveOutletId()).catch(() => {});
  return await getOrdersInternal(skipShiftCheck, true);
}

/**
 * Public Server Action for fetching all active orders across all dates.
 * Strictly requires verified admin session.
 */
export async function getAllActiveOrders(skipShiftCheck = false): Promise<any[]> {
  await assertAdminSession();
  touchPosPresence(getActiveOutletId()).catch(() => {});
  return await getOrdersInternal(skipShiftCheck, false);
}

export async function getOrderBadgeCount(): Promise<BadgeCounts> {
  const isAdmin = await isCurrentUserAdmin();
  if (!isAdmin) {
    return { pendingCount: 0, newCount: 0, totalCount: 0, count: 0 };
  }
  touchPosPresence(getActiveOutletId()).catch(() => {});
  const currentBusinessDate = getBusinessDateKey();
  if (
    ordersMemoryCache?.badgeCounts &&
    Date.now() - ordersMemoryCache.mtimeMs < 6000 &&
    ordersMemoryCache.isFiltered === true &&
    ordersMemoryCache.businessDateKey === currentBusinessDate
  ) {
    return ordersMemoryCache.badgeCounts;
  }
  const orders = await getOrdersInternal(true, true);
  if (
    ordersMemoryCache?.badgeCounts &&
    ordersMemoryCache.isFiltered === true &&
    ordersMemoryCache.businessDateKey === currentBusinessDate
  ) {
    return ordersMemoryCache.badgeCounts;
  }
  return computeBadgeCounts(orders);
}

/**
 * Appends archived orders to permanent orders_history.json store and MongoDB.
 * Guarantees no historical order is ever lost even across shifts or after operational pruning.
 */
async function appendToOrdersHistory(ordersToArchive: any[]): Promise<void> {
  if (!ordersToArchive || ordersToArchive.length === 0) return;
  const outletId = getActiveOutletId();
  if (isMongoConfigured()) {
    await appendMongoOrdersHistory(outletId, ordersToArchive);
  }
  const electronDbPath = getElectronSqliteDbPath();
  if (electronDbPath && isServerSqliteAvailable(electronDbPath)) {
    try {
      upsertRemoteOrdersIntoSqlite(electronDbPath, ordersToArchive);
    } catch { /* non-fatal */ }
  }
  // JSON files are strictly append-only audit logs — never read back operationally
  appendDataLog('orders_history_archive', { count: ordersToArchive.length });
}

async function getArchivedOrdersInternal(limit = 100): Promise<any[]> {
  const outletId = getActiveOutletId();
  const electronDbPath = getElectronSqliteDbPath();
  if (electronDbPath && isServerSqliteAvailable(electronDbPath)) {
    try {
      return getSqliteArchivedOrders(electronDbPath, limit);
    } catch (err) {
      console.warn('[SQLite] getArchivedOrders error:', (err as Error)?.message);
    }
  }
  if (isMongoConfigured()) {
    try {
      const mongoHistory = await getMongoArchivedOrders(outletId, limit);
      if (mongoHistory !== null) {
        return mongoHistory;
      }
    } catch (err) {
      console.warn('[MongoDB] getArchivedOrders error:', err);
    }
  }
  return [];
}

/**
 * Public Server Action for fetching archived orders.
 * Strictly requires verified admin session.
 */
export async function getArchivedOrders(limit = 100): Promise<any[]> {
  await assertAdminSession();
  return await getArchivedOrdersInternal(limit);
}

/**
 * Public Server Action for fetching admin orders with date range filtering and historical lookup.
 * Strictly requires verified admin session.
 */
export async function getAdminOrders(options?: {
  dateRange?: 'today' | 'yesterday' | '7days' | '30days' | 'all' | 'custom';
  startDate?: string;
  endDate?: string;
  limit?: number;
}): Promise<any[]> {
  await assertAdminSession();
  const range = options?.dateRange || 'today';
  const outletId = getActiveOutletId();

  // 0. Electron Desktop: indexed SQLite query is the primary source of truth
  const electronDbPath = getElectronSqliteDbPath();
  if (electronDbPath && isServerSqliteAvailable(electronDbPath)) {
    return getSqliteAdminOrders(electronDbPath, {
      dateRange: range,
      startDate: options?.startDate,
      endDate: options?.endDate,
      limit: options?.limit,
    });
  }

  // 1. High-performance indexed path directly through MongoDB
  if (isMongoConfigured()) {
    try {
      const mongoOrders = await getMongoOrdersByDateFilter(outletId, {
        dateRange: range,
        startDate: options?.startDate,
        endDate: options?.endDate,
        limit: options?.limit,
      });
      if (Array.isArray(mongoOrders)) {
        return mongoOrders;
      }
    } catch (err) {
      console.warn('[MongoDB] getAdminOrders indexed query fallback:', err);
    }
  }

  // 2. Fallback for file-based / local storage
  const todayKey = getBusinessDateKey();
  if (range === 'today') {
    const active = await getAllActiveOrders(true);
    return (active || []).filter((o) => {
      const orderDate = o.businessDateKey || getBusinessDateKey(o.createdAt || Date.now());
      if (orderDate === todayKey) return true;
      const s = String(o.status || '').toLowerCase().trim();
      const isUnsettledTable = !o.isSettled && s !== 'cancelled' && s !== 'completed';
      const isRecent = Number(o.createdAt || 0) >= Date.now() - 16 * 60 * 60 * 1000;
      return isUnsettledTable && isRecent;
    }).sort((a, b) => Number(b.createdAt || 0) - Number(a.createdAt || 0));
  }

  const archiveLimit = range === 'yesterday' ? 300 : range === '7days' ? 600 : range === '30days' ? 1000 : options?.limit || 1500;
  const [active, archived] = await Promise.all([
    getAllActiveOrders(true),
    getArchivedOrdersInternal(archiveLimit),
  ]);
  const map = new Map<string, any>();
  if (Array.isArray(active)) {
    active.forEach((o) => {
      if (o?.id) map.set(o.id, o);
    });
  }
  if (Array.isArray(archived)) {
    archived.forEach((o) => {
      if (o?.id && !map.has(o.id)) map.set(o.id, o);
    });
  }
  const all = Array.from(map.values()).sort((a, b) => Number(b.createdAt || 0) - Number(a.createdAt || 0));

  if (range === 'yesterday') {
    const yesterdayDate = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const yKey = getBusinessDateKey(yesterdayDate.getTime());
    return all.filter((o) => {
      const orderDate = o.businessDateKey || getBusinessDateKey(o.createdAt || Date.now());
      return orderDate === yKey;
    });
  }
  if (range === '7days') {
    const cutoff = Date.now() - 7 * 24 * 60 * 60 * 1000;
    return all.filter((o) => Number(o.createdAt || 0) >= cutoff);
  }
  if (range === '30days') {
    const cutoff = Date.now() - 30 * 24 * 60 * 60 * 1000;
    return all.filter((o) => Number(o.createdAt || 0) >= cutoff);
  }
  if (range === 'custom' && options?.startDate && options?.endDate) {
    const startMs = new Date(`${options.startDate}T00:00:00`).getTime();
    const endMs = new Date(`${options.endDate}T23:59:59.999`).getTime();
    return all.filter((o) => {
      const t = Number(o.createdAt || 0);
      return t >= startMs && t <= endMs;
    });
  }
  return all;
}

async function saveOrders(orders: any[], changedOrders?: any[]): Promise<void> {
  const timestamp = Date.now();

  // Keep active operational list bounded (max 500 items, preserving all active orders)
  let boundedOrders = orders;
  if (boundedOrders.length > 500) {
    const active = boundedOrders.filter((o) => o.status === 'New' || o.status === 'Preparing' || (!o.isSettled && o.status !== 'Cancelled'));
    const past = boundedOrders.filter((o) => !((o.status === 'New' || o.status === 'Preparing' || (!o.isSettled && o.status !== 'Cancelled'))));
    const toKeep = past.slice(0, 300);
    const toArchive = past.slice(300);
    if (toArchive.length > 0) {
      appendToOrdersHistory(toArchive).catch((err) => console.error('Archive on saveOrders prune error:', err));
    }
    boundedOrders = [...active, ...toKeep];
  }

  const outletId = getActiveOutletId();
  if (isMongoConfigured()) {
    try {
      await saveMongoActiveOrders(outletId, boundedOrders, changedOrders);
    } catch (err) {
      // Invalidate memory cache before throwing so uncommitted in-place mutations never appear as ghost state
      ordersMemoryCache = null;
      console.error('[MongoDB] saveOrders error:', err);
      throw err;
    }
  }

  if (redis) {
    try {
      const multi = redis.multi();
      multi.del(ordersKey());
      if (boundedOrders.length > 0) {
        const serializedReverse = new Array<string>(boundedOrders.length);
        for (let i = 0; i < boundedOrders.length; i++) {
          serializedReverse[i] = JSON.stringify(boundedOrders[boundedOrders.length - 1 - i]);
        }
        multi.lpush(ordersKey(), ...serializedReverse);
      }
      multi.set(latestOrderTimeKey(), timestamp.toString());
      await multi.exec();
    } catch (err) {
      console.error('Redis error in saveOrders:', err);
      if (!isMongoConfigured()) {
        ordersMemoryCache = null;
        throw new Error(`[Redis] Failed to save orders: ${(err as Error)?.message || 'Redis write failed'}`);
      }
    }
  } else if (isMongoConfigured()) {
    // Keep cross-instance order timestamp updated in MongoDB before returning so serverless runtimes never drop it
    try {
      const db = await getMongoDb();
      if (db) {
        await db.collection('counters').updateOne(
          { outletId, name: 'orders_last_updated' },
          { $set: { timestamp, updatedAt: new Date(timestamp) } },
          { upsert: true }
        );
      }
    } catch {
      // Non-blocking fallback
    }
  }

  latestOrderTimestampCache = { ts: timestamp.toString(), fetchedAt: Date.now() };
  const electronDbPath = getElectronSqliteDbPath();
  if (electronDbPath && isServerSqliteAvailable(electronDbPath)) {
    try {
      const ordersToSync = changedOrders && changedOrders.length > 0 ? changedOrders : boundedOrders;
      upsertRemoteOrdersIntoSqlite(electronDbPath, ordersToSync);
    } catch (sqliteErr) {
      console.warn('[SQLite] saveOrders write error:', (sqliteErr as Error)?.message);
    }
  }
  const mtimeMs = timestamp;
  // Server JSON files are strictly append-only audit logs — never used as operational storage
  appendDataLog('orders_save', { count: boundedOrders.length, changedCount: changedOrders?.length || 0 });

  const currentBusinessDate = getBusinessDateKey();
  const filteredTodayOrders = boundedOrders.filter((o: any) => {
    if (!o) return false;
    const orderDate = o.businessDateKey || getBusinessDateKey(o.createdAt || timestamp);
    if (orderDate === currentBusinessDate) return true;
    const s = String(o.status || '').toLowerCase().trim();
    return !o.isSettled && s !== 'cancelled' && s !== 'completed';
  });
  const ordersById = new Map<string, any>();
  filteredTodayOrders.forEach((o) => {
    if (o?.id) ordersById.set(o.id, o);
  });
  cachedReportsStore = null;
  dailySummaryMemoryCache = null;
  ordersMemoryCache = {
    orders: filteredTodayOrders,
    ordersById,
    mtimeMs,
    badgeCounts: computeBadgeCounts(filteredTodayOrders),
    businessDateKey: currentBusinessDate,
    isFiltered: true,
  };
}

export async function placeOrderCore(
  orderData: any,
  idempotencyKey: string,
  isAdmin: boolean = false,
  incomingDeviceId?: string
) {
  isAdmin = isAdmin === true && await isCurrentUserAdmin();
  if (!orderData || typeof orderData !== 'object') {
    return { success: false, error: 'Invalid order data provided' };
  }
  orderData.source = isAdmin ? 'pos' : 'customer';

  // Rate limiting for customer orders: max 10 requests per 60s
  if (!isAdmin) {
    const rateLimitKey = `order_action:${incomingDeviceId || orderData?.deviceId || 'customer'}`;
    const rl = checkRateLimit(rateLimitKey, 10, 60);
    if (!rl.success) {
      return {
        success: false,
        error: `Too many order requests. Please wait ${rl.resetSeconds} seconds before placing another order.`,
      };
    }
  }

  // Lazily trigger auto-shift check if 2:00 AM crossed
  await maybeCheckAutoResetShift();

  // Strictly validate and sanitize order items
  if (!Array.isArray(orderData.items) || orderData.items.length === 0) {
    return { success: false, error: 'Cart is empty. Please select at least one item.' };
  }

  // Fetch genuine menu items from catalog to prevent price tampering
  const catalog = (await getItems()) || [];
  const catalogMap = new Map<number, any>(
    catalog.map((c: any) => [Number(c.id), c])
  );

  const sanitizedItems: any[] = [];
  for (const rawItem of orderData.items.slice(0, 50)) {
    const isNumericId = rawItem.id != null && !Number.isNaN(Number(rawItem.id)) && typeof rawItem.id !== 'boolean';
    const numericId = isNumericId ? Number(rawItem.id) : null;
    let catalogItem = numericId != null ? catalogMap.get(numericId) : undefined;

    // Resilient fallback: match by exact or lowercase item name if numeric ID didn't match
    if (!catalogItem && rawItem.name) {
      const cleanName = String(rawItem.name).trim().toLowerCase();
      catalogItem = catalog.find((c: any) => String(c.name || '').trim().toLowerCase() === cleanName);
    }

    let price = 0;
    let name = String(rawItem.name || 'Item').slice(0, 100);
    let dietary = rawItem.dietary ? String(rawItem.dietary).slice(0, 30) : undefined;

    if (!isAdmin) {
      // Security: Public customer orders MUST match an existing AVAILABLE menu item in catalog
      if (!catalogItem) {
        return { success: false, error: `Item "${name}" is not currently available on the menu.` };
      }
      const itemStatus = String(catalogItem.status || 'Available').toLowerCase().trim();
      if (itemStatus === 'out of stock' || itemStatus === 'unavailable' || itemStatus === 'inactive' || itemStatus === 'disabled') {
        return { success: false, error: `Item "${catalogItem.name || name}" is currently out of stock.` };
      }
      // Strictly enforce genuine catalog price
      price = Number(catalogItem.price) || 0;
      name = catalogItem.name || name;
      dietary = catalogItem.dietary || dietary;
    } else {
      // Authenticated POS Cashier: use catalog price, or allow custom POS cashier price if explicitly set
      if (catalogItem && (rawItem.price == null || Number(rawItem.price) === Number(catalogItem.price))) {
        price = Number(catalogItem.price) || 0;
      } else {
        price = Math.max(0, Number(rawItem.price) || 0);
      }
    }

    const quantity = Math.max(1, Math.min(99, Math.floor(Number(rawItem.quantity) || 1)));
    const finalId = catalogItem && catalogItem.id != null
      ? catalogItem.id
      : (numericId !== null
        ? numericId
        : (rawItem.id != null && !Number.isNaN(rawItem.id)
          ? String(rawItem.id)
          : `custom-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`));

    const isCombo = Boolean(catalogItem?.isCombo || rawItem.isCombo);
    const comboItems = Array.isArray(catalogItem?.comboItems)
      ? catalogItem.comboItems
      : (Array.isArray(rawItem.comboItems) ? rawItem.comboItems : undefined);
    const originalPrice = Number(catalogItem?.originalPrice || rawItem.originalPrice) || undefined;
    const savingsAmount = Number(catalogItem?.savingsAmount || rawItem.savingsAmount) || undefined;

    sanitizedItems.push({
      id: finalId,
      name,
      price,
      quantity,
      dietary,
      isCombo: isCombo || undefined,
      comboItems: comboItems || undefined,
      originalPrice,
      savingsAmount,
      notes: rawItem.notes ? String(rawItem.notes).slice(0, 200) : undefined,
    });
  }

  // Grand Opening Promotion: Server-side validation and atomic calculation
  const settings = await getSettings();
  const isOfferActive = Boolean(settings?.openingOfferEnabled);
  const configuredTaxRate = Number(
    settings?.taxRatePercent ?? settings?.gstRatePercent ?? settings?.gstRate ?? 5
  );

  // Clean out any client-tampered free promo items
  const cleanLegitimateItems = sanitizedItems.filter(
    (it: any) => !it.isPromoFree && !String(it.name || '').includes('(FREE PROMO)')
  );
  sanitizedItems.length = 0;
  sanitizedItems.push(...cleanLegitimateItems);

  let orderPromotion: any = undefined;
  if (isOfferActive) {
    const offerResult = calculateOpeningOffer(sanitizedItems, true);
    if (offerResult.freeItems.length > 0) {
      sanitizedItems.push(...offerResult.freeItems);
      orderPromotion = offerResult.promotionSnapshot;
    }
  }

  const menuTotal = sanitizedItems.reduce(
    (acc: number, it: any) => acc + (Number(it.price) || 0) * (Number(it.quantity) || 1),
    0,
  );
  const menuTotalPaise = rupeesToPaise(menuTotal);
  const isAdminDiscount = isAdmin
    && typeof orderData.discountAmount === 'number'
    && Number.isFinite(orderData.discountAmount)
    && orderData.discountAmount >= 0;
  const discountPaise = isAdminDiscount ? rupeesToPaise(orderData.discountAmount) : 0;
  const isExplicitTaxExempt = isAdmin
    && orderData.taxAmount === 0
    && (orderData.taxRatePercent === 0 || !orderData.taxRatePercent);
  const isTakeawayOrder = String(orderData.orderType || orderData.tableNumber || '').toLowerCase().includes('takeaway');
  const packingFeeEnabled = isTakeawayOrder;
  const suppliedPackingPaise = typeof orderData.packingCharge === 'number'
    && Number.isFinite(orderData.packingCharge)
    && orderData.packingCharge >= 0
    ? rupeesToPaise(orderData.packingCharge)
    : undefined;
  const roundOffPaise = isAdmin
    && typeof orderData.roundOff === 'number'
    && Number.isFinite(orderData.roundOff)
    ? rupeesToPaise(orderData.roundOff)
    : 0;
  const safeConfiguredTaxRate = Number.isFinite(configuredTaxRate)
    && configuredTaxRate >= 0
    && configuredTaxRate <= 100
    ? configuredTaxRate
    : 5;

  const calculation = calculateBill({
    menuTotalPaise,
    discountPaise,
    packingChargePaise: suppliedPackingPaise,
    roundOffPaise,
    taxRatePercent: isExplicitTaxExempt ? 0 : safeConfiguredTaxRate,
    taxExempt: isExplicitTaxExempt,
    isTakeaway: isTakeawayOrder,
    packingFeeEnabled,
  });

  const subtotal = paiseToRupees(calculation.taxableBasePaise);
  const discountAmount = paiseToRupees(calculation.discountPaise);
  const taxAmount = paiseToRupees(calculation.taxPaise);
  const packingCharge = paiseToRupees(calculation.packingChargePaise);
  const roundOff = paiseToRupees(calculation.roundOffPaise);
  const totalAmount = paiseToRupees(calculation.grandTotalPaise);

  // Security: only authenticated POS users can set status to 'Completed'. Public orders always start as 'New'.
  const initialStatus = isAdmin && orderData.status === 'Completed' ? 'Completed' : 'New';

  const cleanTable = String(orderData.tableNumber || 'Takeaway').trim().slice(0, 50);
  const cleanCustomerName = String(orderData.customerName || '').replace(/[^a-zA-Z0-9\s.'-]/g, '').trim().slice(0, 30) || (isAdmin ? 'Guest' : 'Customer');
  const cleanWaiterName = orderData.waiterName ? String(orderData.waiterName).replace(/[^a-zA-Z0-9\s.'-]/g, '').trim().slice(0, 40) : undefined;
  const safeIdempotencyKey = String(idempotencyKey || crypto.randomUUID()).trim();
  const cleanDeviceId = String(incomingDeviceId || orderData.deviceId || '').trim();
  const isPosOrder = Boolean(isAdmin || orderData.source === 'pos');
  const timestamp = Date.now();
  const trackingToken = crypto.randomUUID();
  const ONE_HOUR_MS = 60 * 60 * 1000; // 1 hour = 60 minutes = 3,600,000 ms

  // === TABLE VALIDATION FOR DINe-IN ORDERS ===
  // Skip validation for takeaway orders; only validate dine-in tables against database
  if (!isTakeawayOrder && cleanTable && cleanTable.toLowerCase() !== 'takeaway') {
    // Normalize table number for comparison (strip 'table', 'tbl', 't' prefixes)
    const normalizeTable = (tbl: any): string => {
      if (!tbl) return '';
      return String(tbl).trim().toLowerCase().replace(/^(table|tbl|t)\s*[-_:]*\s*/i, '').trim();
    };
    const normalizedInput = normalizeTable(cleanTable);

    // Reject table "0", negative numbers, empty, or non-numeric table numbers
    if (!normalizedInput || normalizedInput === '0' || isNaN(Number(normalizedInput))) {
      return { success: false, error: 'Invalid table. Please contact staff.' };
    }

    const numericTable = Number(normalizedInput);
    if (numericTable < 1) {
      return { success: false, error: 'Invalid table. Please contact staff.' };
    }

    // Validate table exists in database (SQLite for Electron, MongoDB for browser)
    const tableExists = await validateTableExistsInDatabase(normalizedInput, numericTable, { allowBypass: isAdmin });
    if (!tableExists) {
      return { success: false, error: 'Invalid table. Please contact staff.' };
    }
  }

  return await ordersLock.runExclusive(async () => {
    // 1. Check idempotency in Redis if active
    if (redis) {
      try {
        const hasOrder = await redis.hget(`${getRedisPrefix()}:idempotency`, safeIdempotencyKey);
        if (hasOrder) {
          return { success: true, dbPersisted: true, orderId: hasOrder, note: 'duplicate_prevented' };
        }
      } catch (redisErr) {
        console.error('Redis idempotency read error:', redisErr);
      }
    }

    const orders = await getOrdersInternal();
    const existing = orders.find((o: any) =>
      o.idempotencyKey === safeIdempotencyKey ||
      (Array.isArray(o.idempotencyKeys) && o.idempotencyKeys.includes(safeIdempotencyKey))
    );
    if (existing) {
      return { success: true, dbPersisted: true, orderId: existing.id, trackingToken: existing.trackingToken, note: 'duplicate_prevented' };
    }

    // STRICT SAME-DEVICE WITHIN 1-HOUR CHECK & MERGE:
    // Only customer devices (!isPosOrder) with a verified cleanDeviceId can merge.
    // If an order comes from ANY other device or no deviceId is provided, treat it as a new customer.
    let activeOrderToMerge: any = null;

    const normalizeTable = (tbl: any): string => {
      if (!tbl) return '';
      return String(tbl).trim().toLowerCase().replace(/^(table|tbl|t)\s*[-_:]*\s*/i, '').trim();
    };
    const incomingNormTable = normalizeTable(cleanTable);

    if (!isPosOrder && cleanDeviceId) {
      // Helper to determine if an existing order is eligible for merging
      const isEligibleOrder = (o: any): boolean => {
        if (!o || o.status === 'Cancelled') return false;

        // An order that was completed and settled with payment cannot be reopened
        if (o.isSettled) return false;
        if (o.status === 'Completed' && o.paymentMode && String(o.paymentMode).toLowerCase() !== 'pending') {
          return false;
        }

        // Must match exact same device ID
        if (!o.deviceId || o.deviceId !== cleanDeviceId) return false;

        // Must match exact same table (normalized, e.g. "4" === "Table 4")
        if (normalizeTable(o.tableNumber) !== incomingNormTable) return false;

        // Senior Dev Architecture: Never merge Takeaway parcel orders with Dine-In table orders
        const isExistingTakeaway = String(o.orderType || o.tableNumber || '').toLowerCase().includes('takeaway');
        if (isExistingTakeaway !== isTakeawayOrder) return false;

        // Must be placed within the 1-hour active dining window
        const orderStartTime = Number(o.createdAt) || Number(o.updatedAt) || timestamp;
        const isWithinOneHour = (timestamp - orderStartTime) <= ONE_HOUR_MS && (timestamp - orderStartTime) >= 0;
        return isWithinOneHour;
      };

      // A. Candidate order ID match (must belong to this same device & table & within 1 hour)
      const candidateId = String(orderData.existingOrderId || orderData.activeOrderId || '').trim().toUpperCase();
      if (candidateId) {
        activeOrderToMerge = orders.find((o: any) => {
          const oid = String(o?.id || '').trim().toUpperCase();
          const matchesId = oid === candidateId || oid === `ORD-${candidateId}` || (candidateId.startsWith('ORD-') && oid === candidateId.slice(4));
          if (!matchesId) return false;
          return isEligibleOrder(o);
        });
      }

      // B. Lookup latest active/recent order from this exact device and table within 1 hour
      if (!activeOrderToMerge) {
        activeOrderToMerge = orders.find((o: any) => isEligibleOrder(o));
      }
    }

    if (activeOrderToMerge) {
      // Record idempotency key for this add-on to prevent duplicate submission
      if (!Array.isArray(activeOrderToMerge.idempotencyKeys)) {
        activeOrderToMerge.idempotencyKeys = activeOrderToMerge.idempotencyKey ? [activeOrderToMerge.idempotencyKey] : [];
      }
      if (!activeOrderToMerge.idempotencyKeys.includes(safeIdempotencyKey)) {
        activeOrderToMerge.idempotencyKeys.push(safeIdempotencyKey);
      }

      // Ensure all existing items have batchNumber 1 if untagged
      const existingItemsWithBatch = (activeOrderToMerge.items || []).map((it: any) => ({
        ...it,
        batchNumber: it.batchNumber || 1,
        isAddon: Boolean(it.isAddon || (it.batchNumber && it.batchNumber > 1)),
      }));

      // Merge new items into the existing bill and KOT batches!
      const currentBatches = Array.isArray(activeOrderToMerge.kotBatches) && activeOrderToMerge.kotBatches.length > 0
        ? activeOrderToMerge.kotBatches
        : [
          {
            id: `${activeOrderToMerge.id}-b1`,
            orderId: activeOrderToMerge.id,
            tableNumber: activeOrderToMerge.tableNumber || cleanTable,
            customerName: activeOrderToMerge.customerName || cleanCustomerName,
            waiterName: cleanWaiterName || activeOrderToMerge.waiterName || undefined,
            batchNumber: 1,
            timestamp: activeOrderToMerge.createdAt || timestamp,
            items: existingItemsWithBatch,
            type: 'NEW' as const,
            isAddon: false,
          }
        ];
      const nextBatchNumber = currentBatches.length + 1;

      // KOT batch contains ONLY the new items ordered in this specific round for kitchen cooking
      const newBatch = {
        id: `${activeOrderToMerge.id}-b${nextBatchNumber}`,
        orderId: activeOrderToMerge.id,
        tableNumber: activeOrderToMerge.tableNumber || cleanTable,
        customerName: activeOrderToMerge.customerName || cleanCustomerName,
        waiterName: cleanWaiterName || activeOrderToMerge.waiterName || undefined,
        tokenNumber: activeOrderToMerge.tokenNumber || undefined,
        batchNumber: nextBatchNumber,
        timestamp,
        items: sanitizedItems.map((it: any) => ({ ...it, batchNumber: nextBatchNumber, isAddon: true })),
        type: 'RUNNING' as const,
        isAddon: true,
      };
      activeOrderToMerge.kotBatches = [...currentBatches, newBatch];

      // Running bill consolidation: if an item is already on the bill, increment quantity instead of adding a duplicate row!
      const updatedItems = existingItemsWithBatch.map((it: any) => ({ ...it }));
      for (const newItem of sanitizedItems) {
        const existingIdx = updatedItems.findIndex((it: any) =>
          !it.isVoided &&
          ((it.id !== undefined && newItem.id !== undefined && it.id === newItem.id) ||
            (it.name && newItem.name && it.name.toLowerCase().trim() === newItem.name.toLowerCase().trim() && Number(it.price) === Number(newItem.price)))
        );
        if (existingIdx >= 0) {
          updatedItems[existingIdx].quantity = (Number(updatedItems[existingIdx].quantity) || 0) + (Number(newItem.quantity) || 1);
          updatedItems[existingIdx].updatedAt = timestamp;
          updatedItems[existingIdx].isAddon = true;
          updatedItems[existingIdx].lastBatchNumber = nextBatchNumber;
        } else {
          updatedItems.push({
            ...newItem,
            batchNumber: nextBatchNumber,
            addedAt: timestamp,
            isAddon: true,
          });
        }
      }
      activeOrderToMerge.items = updatedItems;

      // Recalculate unified financial totals for the merged bill with inclusive 5% GST logic
      const mergedMenuTotal = activeOrderToMerge.items.reduce((acc: number, it: any) => acc + (Number(it.price) * Number(it.quantity) || 0), 0);
      const isTaxExempt = activeOrderToMerge.taxAmount === 0 && (Number(activeOrderToMerge.subtotal) || 0) > 0;
      const mergedDiscount = Number(activeOrderToMerge.discountAmount) || 0;
      const mergedMenuTotalAfterDiscount = Math.max(0, Math.round((mergedMenuTotal - mergedDiscount) * 100) / 100);

      const mergedBaseSubtotal = activeOrderToMerge.items.reduce((acc: number, it: any) => {
        const p = Number(it.price) || 0;
        const bRate = isTaxExempt ? p : Math.round((p / 1.05) * 100) / 100;
        return acc + Math.round((bRate * (Number(it.quantity) || 1)) * 100) / 100;
      }, 0);

      activeOrderToMerge.subtotal = isTaxExempt ? mergedMenuTotal : Math.round(mergedBaseSubtotal * 100) / 100;
      const taxable = Math.max(0, activeOrderToMerge.subtotal - mergedDiscount);
      activeOrderToMerge.taxAmount = isTaxExempt ? 0 : Math.max(0, Math.round((mergedMenuTotalAfterDiscount - taxable) * 100) / 100);
      const isTakeawayMerged = String(activeOrderToMerge.orderType || activeOrderToMerge.tableNumber || '').toLowerCase().includes('takeaway');
      const mergedPacking = isTakeawayMerged
        ? (mergedMenuTotalAfterDiscount > 500 ? Math.round((mergedMenuTotalAfterDiscount * 0.05) * 100) / 100 : 0)
        : (Number(activeOrderToMerge.packingCharge) || 0);
      activeOrderToMerge.packingCharge = mergedPacking;
      activeOrderToMerge.roundOff = 0;
      activeOrderToMerge.totalAmount = Math.max(0, Math.round((mergedMenuTotalAfterDiscount + mergedPacking) * 100) / 100);

      // Preserve promotional snapshot across merged rounds
      if (orderPromotion) {
        if (activeOrderToMerge.promotion) {
          activeOrderToMerge.promotion.paidQuantity = (Number(activeOrderToMerge.promotion.paidQuantity) || 0) + orderPromotion.paidQuantity;
          activeOrderToMerge.promotion.freeQuantity = (Number(activeOrderToMerge.promotion.freeQuantity) || 0) + orderPromotion.freeQuantity;
          activeOrderToMerge.promotion.totalQuantity = (Number(activeOrderToMerge.promotion.totalQuantity) || 0) + orderPromotion.totalQuantity;
          activeOrderToMerge.promotion.promoDiscount = (Number(activeOrderToMerge.promotion.promoDiscount) || 0) + orderPromotion.promoDiscount;
        } else {
          activeOrderToMerge.promotion = { ...orderPromotion };
        }
      }

      activeOrderToMerge.updatedAt = timestamp;
      activeOrderToMerge.isMerged = true;
      activeOrderToMerge.hasAddons = true;
      activeOrderToMerge.totalRounds = nextBatchNumber;
      activeOrderToMerge.lastAddonAt = timestamp;

      // Keep device ID attached
      if (!activeOrderToMerge.deviceId && cleanDeviceId) {
        activeOrderToMerge.deviceId = cleanDeviceId;
      }
      if (cleanWaiterName) {
        activeOrderToMerge.waiterName = cleanWaiterName;
      }

      // Reactivate order to Preparing so kitchen staff is notified to cook the new items
      if (activeOrderToMerge.status === 'Completed' || activeOrderToMerge.status === 'Ready') {
        activeOrderToMerge.status = 'Preparing';
      }

      // Queue new batch for kitchen auto-print
      activeOrderToMerge.pendingKotBatch = newBatch;
      activeOrderToMerge.billPrintCount = 0; // Unified bill to be printed on checkout
      activeOrderToMerge.printCount = 0;
      activeOrderToMerge.source = 'customer';
      activeOrderToMerge.isCustomerOrder = true;
      activeOrderToMerge.isPosOrder = false;

      await saveOrders(orders, [activeOrderToMerge]);

      if (redis) {
        try {
          await redis.hset(`${getRedisPrefix()}:idempotency`, safeIdempotencyKey, activeOrderToMerge.id);
        } catch {
          // ignore
        }
      }

      return {
        success: true,
        dbPersisted: true,
        orderId: activeOrderToMerge.id,
        trackingToken: activeOrderToMerge.trackingToken,
        isAddon: true,
        isMerged: true,
        batchNumber: nextBatchNumber,
        order: {
          id: activeOrderToMerge.id,
          ...(isAdmin && activeOrderToMerge.invoiceNo ? { invoiceNo: activeOrderToMerge.invoiceNo } : {}),
          tableNumber: activeOrderToMerge.tableNumber,
          customerName: activeOrderToMerge.customerName,
          status: activeOrderToMerge.status,
          createdAt: activeOrderToMerge.createdAt,
          updatedAt: activeOrderToMerge.updatedAt,
          items: activeOrderToMerge.items,
          subtotal: activeOrderToMerge.subtotal,
          discountAmount: activeOrderToMerge.discountAmount || 0,
          taxAmount: activeOrderToMerge.taxAmount,
          roundOff: activeOrderToMerge.roundOff,
          totalAmount: activeOrderToMerge.totalAmount,
          kotBatches: isAdmin
            ? activeOrderToMerge.kotBatches
            : (Array.isArray(activeOrderToMerge.kotBatches)
                ? activeOrderToMerge.kotBatches.map(({ invoiceNo: _inv, ...rest }: any) => rest)
                : activeOrderToMerge.kotBatches),
          isMerged: true,
          totalRounds: nextBatchNumber,
          promotion: activeOrderToMerge.promotion || undefined,
        },
      };
    }

    // NEW CUSTOMER ORDER:
    // Placed from a new device, or >1 hour has elapsed, or admin POS order
    const requestedId = (isAdmin && orderData?.id && String(orderData.id).startsWith('ORD-'))
      ? String(orderData.id).trim()
      : '';
    const isIdTaken = Boolean(requestedId && orders.some((o: any) => o?.id === requestedId));
    const orderId = (requestedId && !isIdTaken)
      ? requestedId
      : `ORD-${Math.floor(100000 + Math.random() * 900000)}`;
    const initialItemsWithBatch = sanitizedItems.map((it: any) => ({ ...it, batchNumber: 1, isAddon: false }));
    // Auto-disambiguate client names if multiple guests are seated at the same table
    let resolvedCustomerName = cleanCustomerName;
    if (cleanTable.toLowerCase() !== 'takeaway' && (!orderData.customerName || cleanCustomerName.toLowerCase() === 'guest')) {
      const activeOnThisTable = orders.filter((o: any) =>
        !o.isSettled &&
        o.status !== 'Cancelled' &&
        !(o.status === 'Completed' && o.invoiceNo) &&
        normalizeTable(o.tableNumber) === incomingNormTable
      );
      if (activeOnThisTable.length > 0) {
        resolvedCustomerName = `Client ${activeOnThisTable.length + 1}`;
      }
    }

    // Security: Only verified POS cashiers/admins can complete or settle an order upon creation
    const isCompletedSale = isAdmin && (initialStatus === 'Completed' || Boolean(orderData.isSettled));

    // Assign official persistent Invoice ID immediately to every order!
    // Format: YY/MM/DD/XXXX (e.g. 26/11/25/0001)
    let assignedInvoice = '';
    const businessDateKey = getBusinessDateKey();
    const customInvoiceUpper = orderData.invoiceNo ? String(orderData.invoiceNo).toUpperCase().trim() : '';
    const isTempOfflineInvoice = String(orderData.invoiceNo || '').startsWith('INV-OFF-');

    // Check if custom invoice is valid for this business date
    // Must: exist, not be offline temp, match current business date, not already allocated
    let hasValidCustom = false;
    // Parse the invoice to verify it matches current business date
    // parsedSeq is used later for counter seeding after mutex check
    const parsedSeq = parseInvoiceSequenceCore(customInvoiceUpper, businessDateKey);

    if (customInvoiceUpper && !isTempOfflineInvoice && parsedSeq > 0) {
      // Verify against in-memory orders (already within ordersLock)
      const isNotInMemory = !orders.some((o: any) => o.invoiceNo && String(o.invoiceNo).toUpperCase() === customInvoiceUpper);

      if (isNotInMemory) {
        // Distributed stores need atomic validation with invoiceMutex to prevent race conditions
        // The mutex ensures no other process allocates between our check and assignment
        const hasDistributedStore = Boolean(redis) || isMongoConfigured();

        if (hasDistributedStore) {
          // Use invoiceMutex for distributed-safe validation
          hasValidCustom = await invoiceMutex.runExclusive(async () => {
            // Double-check in-memory within mutex
            if (orders.some((o: any) => o.invoiceNo && String(o.invoiceNo).toUpperCase() === customInvoiceUpper)) {
              return false;
            }

            // Check Redis counter
            if (redis) {
              try {
                const counterKey = `${getRedisPrefix()}:invoice_sequence:${businessDateKey}`;
                const currentSeq = await redis.get(counterKey);
                const currentSeqNum = parseInt(currentSeq || '0', 10);
                // If counter is at or past our sequence, it's already allocated
                if (currentSeqNum >= parsedSeq) {
                  return false;
                }
                // Ensure counter is seeded to at least the parsed sequence
                if (currentSeqNum < parsedSeq) {
                  await redis.set(counterKey, parsedSeq.toString());
                }
                return true;
              } catch {
                return true; // Fall back to allowing it
              }
            }

            // Check MongoDB counter
            if (isMongoConfigured()) {
              try {
                const db = await getMongoDb();
                if (db) {
                  const counterDoc = await db.collection('counters').findOne(
                    { outletId: getActiveOutletId(), name: `invoice_sequence_${businessDateKey}` },
                    { projection: { seq: 1 } }
                  );
                  const currentSeqNum = counterDoc?.seq || 0;
                  if (currentSeqNum >= parsedSeq) {
                    return false;
                  }
                  // Ensure counter is seeded to at least the parsed sequence
                  if (currentSeqNum < parsedSeq) {
                    await db.collection('counters').updateOne(
                      { outletId: getActiveOutletId(), name: `invoice_sequence_${businessDateKey}` },
                      { $max: { seq: parsedSeq } },
                      { upsert: true }
                    );
                  }
                  return true;
                }
                return true;
              } catch {
                return true; // Fall back to allowing it
              }
            }

            return true;
          });
        } else {
          // No distributed store - local mode, in-memory check is sufficient
          hasValidCustom = true;
        }
      }
    }

    if (hasValidCustom) {
      // Update the counter to ensure it's at least at this sequence
      if (redis) {
        try {
          const counterKey = `${getRedisPrefix()}:invoice_sequence:${businessDateKey}`;
          const currentSeq = await redis.get(counterKey);
          const currentSeqNum = parseInt(currentSeq || '0', 10);
          if (currentSeqNum < parsedSeq) {
            await redis.set(counterKey, parsedSeq.toString());
          }
        } catch {
          // Ignore Redis errors
        }
      } else if (isMongoConfigured()) {
        try {
          const db = await getMongoDb();
          if (db) {
            await db.collection('counters').updateOne(
              { outletId: getActiveOutletId(), name: `invoice_sequence_${businessDateKey}` },
              { $max: { seq: parsedSeq } },
              { upsert: true }
            );
          }
        } catch {
          // Ignore MongoDB errors
        }
      }

      assignedInvoice = String(orderData.invoiceNo).trim();
    } else {
      assignedInvoice = await allocateNextInvoiceNumberInternal();
    }

    let assignedTokenNumber: string | undefined = undefined;
    if (isTakeawayOrder) {
      assignedTokenNumber = await allocateTakeawayToken(orderData.tokenNumber);
    }

    // Senior Dev Architecture: Check if takeaway parcel order is linked to a dining table
    const rawLinkedTable = String(orderData.linkedTable || orderData.dineInTable || '').trim();
    let resolvedLinkedTable = rawLinkedTable ? normalizeTable(rawLinkedTable) : undefined;
    if (!resolvedLinkedTable && isTakeawayOrder && cleanTable && !cleanTable.toLowerCase().includes('takeaway')) {
      const candidateTable = normalizeTable(cleanTable);
      if (candidateTable && candidateTable !== 'takeaway') {
        resolvedLinkedTable = candidateTable;
      }
    }

    const resolvedOrderType: 'Takeaway' | 'Dine-In' = isTakeawayOrder ? 'Takeaway' : (orderData.orderType || 'Dine-In');
    const resolvedTableNumber = isTakeawayOrder
      ? (resolvedLinkedTable
          ? `Table ${resolvedLinkedTable} (Parcel #${assignedTokenNumber || 'Takeaway'})`
          : (assignedTokenNumber ? `Takeaway ${assignedTokenNumber}` : 'Takeaway'))
      : cleanTable;

    const newOrder = {
      id: orderId,
      source: isPosOrder ? 'pos' : 'customer',
      isPosOrder,
      isCustomerOrder: !isPosOrder,
      invoiceNo: assignedInvoice,
      tokenNumber: assignedTokenNumber,
      linkedTable: resolvedLinkedTable,
      isSettled: isCompletedSale,
      settledAt: isCompletedSale ? timestamp : undefined,
      paymentMode: isCompletedSale && orderData.paymentMode ? String(orderData.paymentMode).trim() : 'Pending',
      deviceId: cleanDeviceId || undefined,
      trackingToken,
      items: initialItemsWithBatch,
      promotion: orderPromotion || undefined,
      subtotal,
      discountAmount,
      packingCharge,
      taxAmount,
      roundOff,
      totalAmount,
      orderType: resolvedOrderType,
      tableNumber: resolvedTableNumber,
      customerName: resolvedCustomerName,
      waiterName: cleanWaiterName,
      customerPhone: orderData.customerPhone ? String(orderData.customerPhone).slice(0, 20).trim() : undefined,
      notes: orderData.notes ? String(orderData.notes).slice(0, 300).trim() : undefined,
      status: initialStatus,
      createdAt: timestamp,
      businessDateKey: getBusinessDateKey(timestamp),
      kotPrintCount: 0,
      kotPrinted: false,
      printCount: 0,
      billPrintCount: 0,
      billPrinted: false,
      idempotencyKey: safeIdempotencyKey,
      idempotencyKeys: [safeIdempotencyKey],
      kotBatches: [
        {
          id: `${orderId}-b1`,
          orderId,
          invoiceNo: assignedInvoice,
          tableNumber: resolvedTableNumber,
          customerName: resolvedCustomerName,
          customerPhone: orderData.customerPhone ? String(orderData.customerPhone).slice(0, 20).trim() : undefined,
          notes: orderData.notes ? String(orderData.notes).slice(0, 300).trim() : undefined,
          waiterName: cleanWaiterName,
          tokenNumber: assignedTokenNumber,
          batchNumber: 1,
          timestamp,
          items: initialItemsWithBatch,
          type: 'NEW' as const,
          isAddon: false
        }
      ],
      totalRounds: 1,
      isMerged: false,
    };

    orders.unshift(newOrder);
    await saveOrders(orders, [newOrder]);

    if (redis) {
      try {
        await redis.hset(`${getRedisPrefix()}:idempotency`, safeIdempotencyKey, orderId);
      } catch {
        // ignore
      }
    }

    return {
      success: true,
      dbPersisted: true,
      orderId: newOrder.id,
      trackingToken,
      order: {
        id: newOrder.id,
        tokenNumber: newOrder.tokenNumber,
        tableNumber: newOrder.tableNumber,
        orderType: newOrder.orderType,
        customerName: newOrder.customerName,
        status: newOrder.status,
        createdAt: newOrder.createdAt,
        items: newOrder.items,
        subtotal: newOrder.subtotal,
        discountAmount: newOrder.discountAmount || 0,
        packingCharge: newOrder.packingCharge || 0,
        taxAmount: newOrder.taxAmount,
        roundOff: newOrder.roundOff,
        totalAmount: newOrder.totalAmount,
        kotBatches: isAdmin
          ? newOrder.kotBatches
          : (Array.isArray(newOrder.kotBatches)
              ? newOrder.kotBatches.map(({ invoiceNo: _inv, ...rest }: any) => rest)
              : newOrder.kotBatches),
        totalRounds: 1,
      },
    };
  });
}

export async function placeOrder(orderData: any, idempotencyKey: string) {
  const cookieStore = await cookies();
  const isAdmin = await isCurrentUserAdmin();
  const cookieDeviceId = cookieStore.get('shifa_customer_device_id')?.value;
  // Security: For customer orders, prioritize verified server cookie to prevent device ID impersonation
  const deviceId = (!isAdmin && cookieDeviceId) ? cookieDeviceId : (orderData?.deviceId || cookieDeviceId || '');
  if (!isAdmin) {
    const settings = await getSettings();
    if (settings?.acceptOrders === false) {
      return { success: false, error: 'Digital ordering is currently paused by the restaurant. Please contact staff.' };
    }
    if (String(orderData?.orderType || '').trim() !== 'Takeaway') {
      const tableMatch = String(orderData?.tableNumber || '').match(/(\d+)/);
      if (!tableMatch || typeof orderData?.qrToken !== 'string'
        || !verifyTableQrToken(tableMatch[1], orderData.qrToken)) {
        return { success: false, error: 'Invalid or missing table QR token.' };
      }
    }
    const electronDbPath = getElectronSqliteDbPath();
    const hasLocalSqlite = Boolean(electronDbPath && isServerSqliteAvailable(electronDbPath));
    const db = isMongoConfigured() ? await getMongoDb() : null;
    if (!db) {
      if (!hasLocalSqlite && !redis) {
        return { success: false, error: 'Customer QR ordering is unavailable.' };
      }
      return await placeOrderCore(orderData, idempotencyKey, false, deviceId);
    }
    const outletId = getActiveOutletId();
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
      return { success: false, error: 'Customer QR ordering is paused. Please contact restaurant staff.' };
    }
    const pendingCount = await db.collection('orders_active').countDocuments({
      outletId,
      status: { $in: ['New', 'Preparing', 'Ready'] },
    });
    await db.collection('_qr_capacity').updateOne(
      { outletId },
      {
        $setOnInsert: {
          outletId,
          pendingReservations: 0,
          reservations: [],
          updatedAt: Date.now(),
        },
      },
      { upsert: true },
    );
    const now = Date.now();
    await db.collection('_qr_capacity').updateOne(
      { outletId },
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
    const reservationId = crypto.randomUUID();
    const reservation = await db.collection('_qr_capacity').findOneAndUpdate(
      { outletId, pendingReservations: { $lt: Math.max(0, 100 - pendingCount) } },
      ({
        $push: { reservations: { id: reservationId, expiresAt: now + 30000 } },
        $inc: { pendingReservations: 1 },
        $set: { updatedAt: now },
      } as any),
      { upsert: false, returnDocument: 'after' },
    );
    if (!reservation) {
      return { success: false, error: 'The restaurant is currently busy. Please contact restaurant staff.' };
    }
    try {
      return await placeOrderCore(orderData, idempotencyKey, false, deviceId);
    } finally {
      await db.collection('_qr_capacity').updateOne(
        { outletId },
        ({
          $pull: { reservations: { id: reservationId } },
          $inc: { pendingReservations: -1 },
          $set: { updatedAt: Date.now() },
        } as any),
      );
    }
  }
  return placeOrderCore(orderData, idempotencyKey, isAdmin, deviceId);
}

export async function updateOrderStatus(orderId: string, status: string, reason?: string) {
  await assertAdminSession();
  const cleanId = String(orderId || '').trim();
  const cleanReason = String(reason || 'Cancelled by staff').trim();
  const normStatus = String(status || '').trim();
  const isCancelled = normStatus.toLowerCase() === 'cancelled' || normStatus.toLowerCase() === 'canceled';

  await ordersLock.runExclusive(async () => {
    const orders = await getOrders(true);
    const index = orders.findIndex((o: any) => {
      if (!o?.id) return false;
      const oid = String(o.id).trim().toUpperCase();
      const cid = cleanId.toUpperCase();
      return oid === cid || oid === `ORD-${cid}` || cid === `ORD-${oid}`;
    });
    if (index !== -1) {
      orders[index].status = isCancelled ? 'Cancelled' : normStatus;
      orders[index].updatedAt = Date.now();
      if (isCancelled) {
        orders[index].isSettled = true; // Vacates dining table and removes from active running tabs
        orders[index].cancelledAt = Date.now();
        orders[index].cancelReason = cleanReason;
        orders[index].pendingKotBatch = null;
        if (Array.isArray(orders[index].items)) {
          orders[index].items.forEach((it: any) => {
            it.isVoided = true;
            if (!it.voidReason) it.voidReason = cleanReason;
          });
        }
      }
      await saveOrders(orders, [orders[index]]);
    } else if (isCancelled) {
      // Check if order exists in orders_history and update it there as well
      try {
        let historyOrders: any[] = [];
        const historyFile = getEffectiveFilePath(getOrdersHistoryPath());
        try {
          const data = await fs.readFile(/*turbopackIgnore: true*/ historyFile, 'utf-8');
          historyOrders = JSON.parse(data);
          if (!Array.isArray(historyOrders)) historyOrders = [];
        } catch {
          historyOrders = [];
        }

        const hIndex = historyOrders.findIndex((o: any) => {
          if (!o?.id) return false;
          const oid = String(o.id).trim().toUpperCase();
          const cid = cleanId.toUpperCase();
          return oid === cid || oid === `ORD-${cid}` || cid === `ORD-${oid}`;
        });
        if (hIndex !== -1) {
          historyOrders[hIndex].status = 'Cancelled';
          historyOrders[hIndex].isSettled = true;
          historyOrders[hIndex].updatedAt = Date.now();
          historyOrders[hIndex].cancelledAt = Date.now();
          historyOrders[hIndex].cancelReason = cleanReason;
          if (Array.isArray(historyOrders[hIndex].items)) {
            historyOrders[hIndex].items.forEach((it: any) => {
              it.isVoided = true;
              if (!it.voidReason) it.voidReason = cleanReason;
            });
          }
          await atomicWriteFile(getOrdersHistoryPath(), JSON.stringify(historyOrders));
          if (isMongoConfigured()) {
            await appendMongoOrdersHistory(getActiveOutletId(), [historyOrders[hIndex]]);
          }
        }
      } catch (hErr: any) {
        if (String(hErr?.message || '').includes('[MongoDB]')) {
          throw hErr;
        }
        console.warn('Could not update order in history:', hErr);
      }
    }
  });
  revalidatePath('/admin');
  revalidatePath('/admin/orders');
  revalidatePath('/admin/pos');
  revalidatePath('/order-status');
  return { success: true, dbPersisted: true };
}

export type MergeTableResult =
  | { success: true; dbPersisted?: boolean; primaryOrder: any; mergedOrderIds: string[]; message: string; error?: undefined }
  | { success: false; error: string; primaryOrder?: undefined; mergedOrderIds?: undefined; message?: undefined };

export async function mergeTableOrders(
  tableNumber: string,
  primaryOrderId?: string
): Promise<MergeTableResult> {
  await assertAdminSession();
  const cleanTable = String(tableNumber || '').trim();
  const normalizeTable = (tbl: any): string => {
    if (!tbl) return '';
    return String(tbl).trim().toLowerCase().replace(/^(table|tbl|t)\s*[-_:]*\s*/i, '').trim();
  };
  const targetNorm = normalizeTable(cleanTable);
  if (!targetNorm) {
    return { success: false, error: 'Valid table number is required to merge bills.' };
  }

  return await ordersLock.runExclusive(async () => {
    const orders = await getOrders(true);
    // Find all active unsettled orders for this table
    const tableOrders = orders.filter((o: any) => {
      if (!o || o.status === 'Cancelled') return false;
      if (o.isSettled) return false;
      if (o.status === 'Completed' && o.paymentMode && String(o.paymentMode).toLowerCase() !== 'pending' && o.invoiceNo) return false;
      return normalizeTable(o.tableNumber) === targetNorm;
    });

    if (tableOrders.length < 2) {
      return { success: false, error: `At least 2 active orders are required to merge for Table ${cleanTable}. Found ${tableOrders.length}.` };
    }

    // Determine primary order (earliest created or matching primaryOrderId)
    tableOrders.sort((a, b) => (Number(a.createdAt) || 0) - (Number(b.createdAt) || 0));
    const primary = primaryOrderId
      ? tableOrders.find((o) => o.id === primaryOrderId) || tableOrders[0]
      : tableOrders[0];

    const secondaries = tableOrders.filter((o) => o.id !== primary.id);
    const timestamp = Date.now();

    // Ensure primary has kotBatches
    const currentBatches: KOTBatch[] = Array.isArray(primary.kotBatches) && primary.kotBatches.length > 0
      ? [...primary.kotBatches]
      : [
        {
          id: `${primary.id}-b1`,
          orderId: primary.id,
          tableNumber: primary.tableNumber,
          batchNumber: 1,
          timestamp: primary.createdAt || timestamp,
          items: (primary.items || []).map((it: any) => ({ ...it, batchNumber: it.batchNumber || 1 })),
          type: 'NEW' as const,
        },
      ];

    const combinedItems = (primary.items || []).map((it: any) => ({
      ...it,
      batchNumber: it.batchNumber || 1,
    }));

    let nextBatchNumber = currentBatches.length + 1;
    const mergedOrderIds: string[] = [];

    for (const sec of secondaries) {
      mergedOrderIds.push(sec.id);
      const secBatches = Array.isArray(sec.kotBatches) && sec.kotBatches.length > 0
        ? sec.kotBatches
        : [
          {
            id: `${sec.id}-b1`,
            orderId: sec.id,
            tableNumber: sec.tableNumber,
            batchNumber: 1,
            timestamp: sec.createdAt || timestamp,
            items: sec.items || [],
            type: 'NEW' as const,
          },
        ];

      for (const b of secBatches) {
        const batchNum = nextBatchNumber++;
        const newBatch: KOTBatch = {
          id: `${primary.id}-b${batchNum}`,
          orderId: primary.id,
          tableNumber: primary.tableNumber,
          batchNumber: batchNum,
          timestamp: b.timestamp || timestamp,
          items: (b.items || []).map((it: any) => ({
            ...it,
            batchNumber: batchNum,
            isAddon: true,
          })),
          type: 'RUNNING' as const,
          isAddon: true,
        };
        currentBatches.push(newBatch);

        // Consolidate into combinedItems so identical dishes are never duplicated on the table bill
        for (const item of (b.items || [])) {
          const existingIdx = combinedItems.findIndex((it: any) =>
            !it.isVoided &&
            ((it.id !== undefined && item.id !== undefined && it.id === item.id) ||
              (it.name && item.name && it.name.toLowerCase().trim() === item.name.toLowerCase().trim() && Number(it.price) === Number(item.price)))
          );
          if (existingIdx >= 0) {
            combinedItems[existingIdx].quantity = (Number(combinedItems[existingIdx].quantity) || 0) + (Number(item.quantity) || 1);
            combinedItems[existingIdx].updatedAt = timestamp;
            combinedItems[existingIdx].isAddon = true;
          } else {
            combinedItems.push({
              ...item,
              batchNumber: batchNum,
              addedAt: b.timestamp || timestamp,
              isAddon: true,
            });
          }
        }
      }

      // Mark secondary order as merged & cancelled
      sec.status = 'Cancelled';
      sec.isMerged = true;
      sec.mergedIntoOrderId = primary.id;
      sec.note = `Merged into Table ${primary.tableNumber} Order ${primary.id}`;
      sec.updatedAt = timestamp;
    }

    primary.items = combinedItems;
    primary.kotBatches = currentBatches;
    primary.isMerged = true;
    primary.hasAddons = true;
    primary.totalRounds = currentBatches.length;
    primary.lastAddonAt = timestamp;
    primary.updatedAt = timestamp;

    // Recalculate financial totals with inclusive 5% GST and default round-off of ₹0.00
    const activeItems = combinedItems.filter((it: any) => !it.isVoided);
    const mergedMenuTotal = activeItems.reduce((acc: number, it: any) => acc + (Number(it.price) * Number(it.quantity) || 0), 0);
    const discount = Number(primary.discountAmount) || 0;
    const mergedMenuTotalAfterDiscount = Math.max(0, Math.round((mergedMenuTotal - discount) * 100) / 100);

    const mergedBaseSubtotal = activeItems.reduce((acc: number, it: any) => {
      const p = Number(it.price) || 0;
      const bRate = Math.round((p / 1.05) * 100) / 100;
      return acc + Math.round((bRate * (Number(it.quantity) || 1)) * 100) / 100;
    }, 0);

    primary.subtotal = Math.round(mergedBaseSubtotal * 100) / 100;
    const taxable = Math.max(0, primary.subtotal - discount);
    primary.taxAmount = Math.max(0, Math.round((mergedMenuTotalAfterDiscount - taxable) * 100) / 100);
    primary.roundOff = 0;
    primary.totalAmount = mergedMenuTotalAfterDiscount;

    await saveOrders(orders, [primary, ...secondaries]);

    revalidatePath('/admin');
    revalidatePath('/admin/pos');
    revalidatePath('/admin/orders');

    return {
      success: true,
      dbPersisted: true,
      primaryOrder: primary,
      mergedOrderIds,
      message: `Successfully merged ${secondaries.length} bill(s) into Order ${primary.id} (Total: ₹${primary.totalAmount})`,
    };
  });
}

export async function voidOrderItem(
  orderId: string,
  itemIdentifier: number | string,
  reason: string
) {
  await assertAdminSession();
  const cleanOrderId = String(orderId || '').trim();
  const cleanReason = String(reason || 'Item Cancelled').trim();

  return await ordersLock.runExclusive(async () => {
    const orders = await getOrders(true);
    const order = orders.find((o: any) => {
      if (!o?.id) return false;
      const oid = String(o.id).trim().toUpperCase();
      const cid = cleanOrderId.toUpperCase();
      return oid === cid || oid === `ORD-${cid}` || cid === `ORD-${oid}`;
    });

    if (!order) {
      return { success: false, error: 'Order not found' };
    }
    if (order.status === 'Cancelled') {
      return { success: false, error: 'Order is already cancelled' };
    }
    if (order.isSettled) {
      return { success: false, error: 'Cannot void item on an already settled bill' };
    }
    if (!Array.isArray(order.items) || order.items.length === 0) {
      return { success: false, error: 'No items in order' };
    }

    let itemToVoid: any = null;
    if (typeof itemIdentifier === 'number' && itemIdentifier >= 0 && itemIdentifier < order.items.length) {
      itemToVoid = order.items[itemIdentifier];
    } else {
      itemToVoid = order.items.find((it: any) => String(it.id) === String(itemIdentifier) && !it.isVoided);
      if (!itemToVoid) {
        itemToVoid = order.items.find((it: any) => String(it.name).toLowerCase() === String(itemIdentifier).toLowerCase() && !it.isVoided);
      }
    }

    if (!itemToVoid) {
      return { success: false, error: 'Active item not found to void' };
    }
    if (itemToVoid.isVoided) {
      return { success: false, error: 'Item is already voided' };
    }

    const timestamp = Date.now();
    itemToVoid.isVoided = true;
    itemToVoid.voidReason = cleanReason;
    itemToVoid.voidedAt = timestamp;

    // Recalculate totals for active items with inclusive 5% GST logic and ₹0.00 default round-off
    const activeItems = order.items.filter((it: any) => !it.isVoided);
    const menuTotal = activeItems.reduce((acc: number, it: any) => acc + (Number(it.price) * Number(it.quantity) || 0), 0);
    const discount = Number(order.discountAmount) || 0;
    const menuTotalAfterDiscount = Math.max(0, Math.round((menuTotal - discount) * 100) / 100);

    const baseSubtotal = activeItems.reduce((acc: number, it: any) => {
      const p = Number(it.price) || 0;
      const bRate = Math.round((p / 1.05) * 100) / 100;
      return acc + Math.round((bRate * (Number(it.quantity) || 1)) * 100) / 100;
    }, 0);

    order.subtotal = Math.round(baseSubtotal * 100) / 100;
    const taxable = Math.max(0, order.subtotal - discount);
    order.taxAmount = Math.max(0, Math.round((menuTotalAfterDiscount - taxable) * 100) / 100);
    order.roundOff = 0;
    order.totalAmount = menuTotalAfterDiscount;
    order.updatedAt = timestamp;

    // If all items are voided, cancel the whole order
    if (activeItems.length === 0) {
      order.status = 'Cancelled';
      order.cancelReason = 'All items voided: ' + cleanReason;
    }

    // Generate VOID cancellation KOT for the kitchen
    const voidKotBatch: KOTBatch = {
      id: `${order.id}-void-${timestamp}`,
      orderId: order.id,
      tableNumber: String(order.tableNumber || 'Takeaway'),
      batchNumber: (order.kotBatches?.length || 0) + 1,
      timestamp,
      items: [
        {
          id: itemToVoid.id,
          name: itemToVoid.name,
          quantity: itemToVoid.quantity,
          notes: `VOID: ${cleanReason}`,
          dietary: itemToVoid.dietary,
          isVoided: true,
          voidReason: cleanReason,
        },
      ],
      type: 'CANCEL',
      isAddon: false,
    };

    order.kotBatches = [...(order.kotBatches || []), voidKotBatch];
    order.pendingKotBatch = voidKotBatch;

    await saveOrders(orders, [order]);

    revalidatePath('/admin');
    revalidatePath('/admin/orders');
    revalidatePath('/admin/pos');

    return {
      success: true,
      dbPersisted: true,
      order,
      voidedItem: itemToVoid,
      voidKotBatch,
      message: `Voided "${itemToVoid.name}" (${cleanReason})`,
    };
  });
}

export async function settleOrderPayment(
  orderId: string,
  paymentMode: PaymentMethod,
  splitPayment?: { cashAmount: number; upiAmount: number; cardAmount?: number },
  customInvoiceNo?: string,
  updatedData?: {
    items?: any[];
    subtotal?: number;
    discountAmount?: number;
    packingCharge?: number;
    taxAmount?: number;
    roundOff?: number;
    totalAmount?: number;
    waiterName?: string;
    customerName?: string;
  }
) {
  await assertAdminSession();
  const cleanOrderId = String(orderId || '').trim();

  return await ordersLock.runExclusive(async () => {
    const orders = await getOrders(true);
    const order = orders.find((o: any) => {
      if (!o?.id) return false;
      const oid = String(o.id).trim().toUpperCase();
      const cid = cleanOrderId.toUpperCase();
      return oid === cid || oid === `ORD-${cid}` || cid === `ORD-${oid}`;
    });

    if (!order) {
      return { success: false, error: 'Order not found' };
    }

    const timestamp = Date.now();
    order.paymentMode = paymentMode;

    if (updatedData) {
      if (Array.isArray(updatedData.items) && updatedData.items.length > 0) {
        // Grand Opening Promotion: recalculate and preserve promotional free items upon settling
        const cleanIncoming = updatedData.items.filter(
          (it: any) => !it.isPromoFree && !String(it.name || '').includes('(FREE PROMO)')
        );
        const settings = await getSettings();
        const isOfferActive = Boolean(settings?.openingOfferEnabled);
        let promoResult: any = null;
        if (isOfferActive) {
          promoResult = calculateOpeningOffer(cleanIncoming, true);
        }
        const finalItems = [...cleanIncoming];
        if (promoResult && promoResult.freeItems.length > 0) {
          finalItems.push(...promoResult.freeItems);
          order.promotion = promoResult.promotionSnapshot;
        } else if (order.promotion?.id === 'opening-biryani-b2g1' || order.promotion?.id === 'opening-dum-biryani-b2g1') {
          order.promotion = undefined;
        }
        order.items = finalItems;
      }
      if (typeof updatedData.subtotal === 'number' && Number.isFinite(updatedData.subtotal)) {
        order.subtotal = Math.max(0, updatedData.subtotal);
      }
      if (typeof updatedData.discountAmount === 'number' && Number.isFinite(updatedData.discountAmount)) {
        order.discountAmount = Math.max(0, Math.min(order.subtotal || 0, updatedData.discountAmount));
      }
      if (typeof updatedData.packingCharge === 'number' && Number.isFinite(updatedData.packingCharge)) {
        order.packingCharge = Math.max(0, updatedData.packingCharge);
      }
      if (typeof updatedData.taxAmount === 'number' && Number.isFinite(updatedData.taxAmount)) {
        order.taxAmount = Math.max(0, updatedData.taxAmount);
      }
      if (typeof updatedData.roundOff === 'number' && Number.isFinite(updatedData.roundOff)) {
        order.roundOff = updatedData.roundOff;
      }
      if (typeof updatedData.totalAmount === 'number' && Number.isFinite(updatedData.totalAmount)) {
        order.totalAmount = Math.max(0, Math.round(updatedData.totalAmount));
      }
      if (updatedData.waiterName !== undefined) {
        order.waiterName = String(updatedData.waiterName).trim() || undefined;
      }
      if (updatedData.customerName !== undefined) {
        order.customerName = String(updatedData.customerName).trim() || order.customerName;
      }
    }

    if (paymentMode === 'Split') {
      const cashPaise = rupeesToPaise(Number(splitPayment?.cashAmount || 0));
      const upiPaise = rupeesToPaise(Number(splitPayment?.upiAmount || 0));
      const cardPaise = rupeesToPaise(Number(splitPayment?.cardAmount || 0));
      const totalSplitPaise = cashPaise + upiPaise + cardPaise;
      const grandTotalPaise = rupeesToPaise(Number(order.totalAmount) || 0);

      if (!validatePaymentSplit(grandTotalPaise, {
        cashPaise,
        upiPaise,
        cardPaise,
      })) {
        return {
          success: false,
          error: `Split amounts (₹${paiseToRupees(totalSplitPaise)}) do not equal order total (₹${order.totalAmount})`,
        };
      }

      order.splitPayment = {
        cashAmount: paiseToRupees(cashPaise),
        upiAmount: paiseToRupees(upiPaise),
        cardAmount: paiseToRupees(cardPaise),
      };
    }

    const currentShift = getBusinessDateKey(timestamp);
    const createdShift = order.businessDateKey || getBusinessDateKey(order.createdAt || timestamp);
    if (createdShift !== currentShift) {
      order.originalBusinessDateKey = createdShift;
      order.carriedOverFromShift = createdShift;
    }
    // Attribute the financial settlement to the shift where payment was collected
    order.businessDateKey = currentShift;
    order.settledBusinessDateKey = currentShift;
    order.isSettled = true;
    order.settledAt = timestamp;
    order.status = 'Completed';
    order.updatedAt = timestamp;

    const businessDateKey = getBusinessDateKey();
    const orderInvoiceUpper = order.invoiceNo ? String(order.invoiceNo).toUpperCase() : '';
    const isTempInvoice = String(order.invoiceNo || '').startsWith('INV-OFF-');

    // Check if invoice needs re-allocation: missing, temporary, or duplicate
    const isInvoiceDuplicate = Boolean(
      orderInvoiceUpper && !isTempInvoice &&
      orders.some((o: any) => o.id !== order.id && o.invoiceNo && String(o.invoiceNo).toUpperCase() === orderInvoiceUpper)
    );
    const isTempOrDuplicate = !order.invoiceNo || isTempInvoice || isInvoiceDuplicate;

    if (isTempOrDuplicate) {
      // Validate custom invoice number if provided
      const customInvoiceUpper = customInvoiceNo ? String(customInvoiceNo).toUpperCase().trim() : '';
      let isCustomValid = false;

      if (customInvoiceUpper && !customInvoiceUpper.startsWith('INV-OFF-')) {
        const parsedSeq = parseInvoiceSequenceCore(customInvoiceUpper, businessDateKey);
        if (parsedSeq > 0) {
          const isNotInCache = !orders.some((o: any) => o.id !== order.id && o.invoiceNo && String(o.invoiceNo).toUpperCase() === customInvoiceUpper);
          if (isNotInCache) {
            const hasDistributedStore = Boolean(redis) || isMongoConfigured();

            if (hasDistributedStore) {
              // Use invoiceMutex for distributed-safe validation
              isCustomValid = await invoiceMutex.runExclusive(async () => {
                // Double-check in-memory within mutex
                if (orders.some((o: any) => o.id !== order.id && o.invoiceNo && String(o.invoiceNo).toUpperCase() === customInvoiceUpper)) {
                  return false;
                }

                // Check Redis counter
                if (redis) {
                  try {
                    const counterKey = `${getRedisPrefix()}:invoice_sequence:${businessDateKey}`;
                    const currentSeq = await redis.get(counterKey);
                    const currentSeqNum = parseInt(currentSeq || '0', 10);
                    if (currentSeqNum >= parsedSeq) {
                      return false;
                    }
                    // Ensure counter is seeded to at least the parsed sequence
                    if (currentSeqNum < parsedSeq) {
                      await redis.set(counterKey, parsedSeq.toString());
                    }
                    return true;
                  } catch {
                    return true;
                  }
                }

                // Check MongoDB counter
                if (isMongoConfigured()) {
                  try {
                    const db = await getMongoDb();
                    if (db) {
                      const counterDoc = await db.collection('counters').findOne(
                        { outletId: getActiveOutletId(), name: `invoice_sequence_${businessDateKey}` },
                        { projection: { seq: 1 } }
                      );
                      const currentSeqNum = counterDoc?.seq || 0;
                      if (currentSeqNum >= parsedSeq) {
                        return false;
                      }
                      // Ensure counter is seeded to at least the parsed sequence
                      if (currentSeqNum < parsedSeq) {
                        await db.collection('counters').updateOne(
                          { outletId: getActiveOutletId(), name: `invoice_sequence_${businessDateKey}` },
                          { $max: { seq: parsedSeq } },
                          { upsert: true }
                        );
                      }
                      return true;
                    }
                    return true;
                  } catch {
                    return true;
                  }
                }

                return true;
              });
            } else {
              // No distributed store - local mode, in-memory check is sufficient
              isCustomValid = true;
            }
          }
        }
      }

      order.invoiceNo = isCustomValid ? customInvoiceNo : await getNextInvoiceNumber();
    }

    await saveOrders(orders, [order]);

    revalidatePath('/admin');
    revalidatePath('/admin/pos');
    revalidatePath('/admin/orders');

    return {
      success: true,
      dbPersisted: true,
      order,
      message: `Order ${order.id} settled successfully (Invoice #${order.invoiceNo}, ${paymentMode})`,
    };
  });
}

export type UpdateRunningOrderResult =
  | { success: true; dbPersisted?: boolean; order: any; newKotBatch?: any; message: string; error?: undefined }
  | { success: false; error: string; order?: undefined; newKotBatch?: undefined; message?: undefined };

/**
 * Updates an active running table order with new items/add-ons and recalculates totals
 * WITHOUT marking it settled or completing it. Keeps it active at the table.
 * Also generates a running KOT batch for any new items.
 */
export async function updateRunningOrder(
  orderId: string,
  updatedData: {
    items: any[];
    subtotal?: number;
    discountAmount?: number;
    packingCharge?: number;
    taxAmount?: number;
    roundOff?: number;
    totalAmount?: number;
    waiterName?: string;
    customerName?: string;
  }
): Promise<UpdateRunningOrderResult> {
  await assertAdminSession();
  const cleanOrderId = String(orderId || '').trim();
  if (!cleanOrderId) {
    return { success: false, error: 'Order ID is required' };
  }

  return await ordersLock.runExclusive(async () => {
    const orders = await getOrders(true);
    const order = orders.find((o: any) => {
      if (!o?.id) return false;
      const oid = String(o.id).trim().toUpperCase();
      const cid = cleanOrderId.toUpperCase();
      return oid === cid || oid === `ORD-${cid}` || cid === `ORD-${oid}`;
    });

    if (!order) {
      return { success: false, error: 'Order not found' };
    }

    if (order.isSettled || (order.status === 'Completed' && order.invoiceNo)) {
      return { success: false, error: 'Cannot update an order that is already settled.' };
    }

    const timestamp = Date.now();
    const existingItems = Array.isArray(order.items) ? order.items : [];
    const incomingItems = Array.isArray(updatedData.items) ? updatedData.items : [];

    // Grand Opening Promotion: Recalculate promotion eligibility whenever an order is modified
    const settings = await getSettings();
    const isOfferActive = Boolean(settings?.openingOfferEnabled);

    // Filter out client-sent or stale free promo items so calculation is strictly server-authoritative
    const cleanIncoming = incomingItems.filter(
      (it: any) => !it.isPromoFree && !String(it.name || '').includes('(FREE PROMO)')
    );

    let promoResult: any = null;
    if (isOfferActive) {
      promoResult = calculateOpeningOffer(cleanIncoming, true);
    }

    const finalIncomingItems = [...cleanIncoming];
    if (promoResult && promoResult.freeItems.length > 0) {
      finalIncomingItems.push(...promoResult.freeItems);
      order.promotion = promoResult.promotionSnapshot;
    } else {
      if (order.promotion?.id === 'opening-biryani-b2g1' || order.promotion?.id === 'opening-dum-biryani-b2g1') {
        order.promotion = undefined;
      }
    }

    // Detect new items or increased quantities to form the add-on KOT batch
    const newItemsForKot: any[] = [];
    const currentBatches = Array.isArray(order.kotBatches) && order.kotBatches.length > 0 ? order.kotBatches : [];
    const nextBatchNumber = currentBatches.length + 1;

    for (const inc of finalIncomingItems) {
      const match = existingItems.find((e: any) =>
        (e.id !== undefined && inc.id !== undefined && e.id === inc.id) ||
        (e.name && inc.name && e.name.toLowerCase().trim() === inc.name.toLowerCase().trim() && Number(e.price) === Number(inc.price))
      );
      if (!match) {
        newItemsForKot.push({
          ...inc,
          batchNumber: nextBatchNumber,
          isAddon: true,
        });
      } else if (Number(inc.quantity) > Number(match.quantity)) {
        const addedQty = Number(inc.quantity) - Number(match.quantity);
        newItemsForKot.push({
          ...inc,
          quantity: addedQty,
          batchNumber: nextBatchNumber,
          isAddon: true,
        });
      }
    }

    if (!order.invoiceNo) {
      order.invoiceNo = await getNextInvoiceNumber();
    }

    let newBatch: any = null;
    if (newItemsForKot.length > 0) {
      newBatch = {
        id: `${order.id}-b${nextBatchNumber}`,
        orderId: order.id,
        invoiceNo: order.invoiceNo,
        tableNumber: order.tableNumber || 'Table',
        customerName: order.customerName,
        customerPhone: order.customerPhone,
        notes: order.notes,
        waiterName: order.waiterName,
        tokenNumber: order.tokenNumber,
        batchNumber: nextBatchNumber,
        timestamp,
        items: newItemsForKot,
        type: 'RUNNING' as const,
        isAddon: true,
      };
      order.kotBatches = [...currentBatches, newBatch];
      order.pendingKotBatch = newBatch;
      order.totalRounds = nextBatchNumber;
      order.hasAddons = true;
      order.lastAddonAt = timestamp;
    }

    order.items = finalIncomingItems;
    if (typeof updatedData.subtotal === 'number') order.subtotal = updatedData.subtotal;
    if (typeof updatedData.discountAmount === 'number') order.discountAmount = updatedData.discountAmount;
    if (typeof updatedData.packingCharge === 'number') order.packingCharge = updatedData.packingCharge;
    if (typeof updatedData.taxAmount === 'number') order.taxAmount = updatedData.taxAmount;
    if (typeof updatedData.roundOff === 'number') order.roundOff = updatedData.roundOff;
    if (typeof updatedData.totalAmount === 'number') order.totalAmount = updatedData.totalAmount;
    if (updatedData.waiterName !== undefined) order.waiterName = String(updatedData.waiterName).trim() || undefined;
    if (updatedData.customerName !== undefined) order.customerName = String(updatedData.customerName).trim() || order.customerName;

    order.updatedAt = timestamp;
    if (order.status !== 'Ready') {
      order.status = 'Preparing';
    }

    await saveOrders(orders, [order]);

    revalidatePath('/admin');
    revalidatePath('/admin/pos');
    revalidatePath('/admin/orders');

    return {
      success: true,
      dbPersisted: true,
      order,
      newKotBatch: newBatch,
      message: newBatch ? `Running order updated & Round ${nextBatchNumber} KOT queued!` : 'Order updated successfully!',
    };
  });
}

export type ReopenOrderResult =
  | { success: true; dbPersisted?: boolean; order: any; message: string; error?: undefined }
  | { success: false; error: string; order?: undefined; message?: undefined };

/**
 * Reopens a completed/settled or takeaway bill into active status so the cashier
 * can reload it into the POS cart, modify items or payment methods, and re-settle.
 * Strictly guarded to orders from today's active shift to protect historical Z-reports.
 */
export async function reopenOrderForEditing(orderId: string): Promise<ReopenOrderResult> {
  await assertAdminSession();
  const cleanOrderId = String(orderId || '').trim();
  if (!cleanOrderId) {
    return { success: false, error: 'Order ID is required' };
  }

  const currentShift = getBusinessDateKey();

  return await ordersLock.runExclusive(async () => {
    const orders = await getOrders(true);
    const order = orders.find((o: any) => {
      if (!o?.id) return false;
      const oid = String(o.id).trim().toUpperCase();
      const cid = cleanOrderId.toUpperCase();
      return oid === cid || oid === `ORD-${cid}` || cid === `ORD-${oid}`;
    });

    if (!order) {
      return { success: false, error: 'Order not found' };
    }

    const orderShift = order.businessDateKey || getBusinessDateKey(order.createdAt || Date.now());
    if (orderShift !== currentShift) {
      return {
        success: false,
        error: "Only orders from today's active shift can be reopened to protect historical Z-reports.",
      };
    }

    order.isSettled = false;
    order.status = 'New';
    order.settledAt = undefined;
    order.reopenedAt = Date.now();
    order.updatedAt = Date.now();

    await saveOrders(orders, [order]);

    revalidatePath('/admin');
    revalidatePath('/admin/pos');
    revalidatePath('/admin/orders');

    return {
      success: true,
      dbPersisted: true,
      order,
      message: `Order #${order.invoiceNo || order.id} reopened into active status.`,
    };
  });
}

export type TransferTableResult =
  | { success: true; dbPersisted?: boolean; order: any; fromTable: string; toTable: string; message: string; error?: undefined }
  | { success: false; error: string; order?: undefined; fromTable?: undefined; toTable?: undefined; message?: undefined };

/**
 * Transfers an active order from its current table to another table.
 */
export async function transferTableOrder(
  orderId: string,
  targetTable: string
): Promise<TransferTableResult> {
  await assertAdminSession();
  const cleanOrderId = String(orderId || '').trim();
  const cleanTarget = String(targetTable || '').trim();
  if (!cleanOrderId || !cleanTarget) {
    return { success: false, error: 'Order ID and target table are required.' };
  }

  return await ordersLock.runExclusive(async () => {
    const orders = await getOrders(true);
    const order = orders.find((o: any) => {
      if (!o?.id) return false;
      const oid = String(o.id).trim().toUpperCase();
      const cid = cleanOrderId.toUpperCase();
      return oid === cid || oid === `ORD-${cid}` || cid === `ORD-${oid}`;
    });

    if (!order) {
      return { success: false, error: 'Order not found' };
    }

    const fromTable = String(order.tableNumber || '');
    const timestamp = Date.now();
    order.tableNumber = cleanTarget;
    order.updatedAt = timestamp;

    if (Array.isArray(order.kotBatches)) {
      order.kotBatches = order.kotBatches.map((b: any) => ({
        ...b,
        tableNumber: cleanTarget,
      }));
    }

    await saveOrders(orders, [order]);

    revalidatePath('/admin');
    revalidatePath('/admin/pos');
    revalidatePath('/admin/orders');

    return {
      success: true,
      dbPersisted: true,
      order,
      fromTable,
      toTable: cleanTarget,
      message: `Order ${order.id} moved from Table ${fromTable} to Table ${cleanTarget}.`,
    };
  });
}

/**
 * Validates that a table number exists in the database.
 * For Electron (desktop): checks SQLite active tables/seat configurations server-side.
 * For Browser (QR ordering): checks MongoDB outlet configurations or active tables.
 * @param tableNumber - The table number as a string (will be normalized)
 * @param numericTable - The table number as a number
 * @param options - Options object
 * @param options.allowBypass - If true, allows bypassing validation (for admin floor plan selection)
 * @returns true if table exists and is active, false otherwise
 */
export async function validateTableExistsInDatabase(tableNumber: string, numericTable: number, options?: { allowBypass?: boolean }): Promise<boolean> {
  try {
    // Allow bypass only when explicitly requested (for admin floor plan selection)
    if (options?.allowBypass) {
      return true;
    }

    // Check if running in Electron desktop environment (works in both server and client contexts)
    if (isElectronDesktop()) {
      // Electron Desktop: Use server-side SQLite directly (no window.electronAPI needed)
      let dbPath = '';
      dbPath = path.join(process.env.APPDATA || '', 'FlowPOS', 'pos.db');

      if (isServerSqliteAvailable(dbPath)) {
        try {
          const tableSeats = getSqliteTableSeats(dbPath);
          const activeTables = tableSeats
            .filter((seat) => seat.status && seat.status !== 'Deleted' && seat.status !== 'disabled')
            .map((seat) => String(seat.tableNumber).trim());

          const tableExists = activeTables.includes(String(numericTable).trim());
          if (!tableExists) {
            console.warn(`Table ${numericTable} not found in SQLite active tables`);
          }
          return tableExists;
        } catch (sqliteErr) {
          console.error('SQLite table validation error:', sqliteErr);
          // Fallback: if SQLite fails, allow the order (degraded mode)
          return true;
        }
      }
      // If SQLite not available, allow order
      return true;
    } else {
      // Browser (QR ordering): Check MongoDB for table configurations
      try {
        const { getMongoSettings } = await import('@/lib/db/repository');
        const settings = await getMongoSettings('default');
        if (settings && settings.pos && settings.pos.tableCount) {
          const maxTable = Number(settings.pos.tableCount);
          if (numericTable >= 1 && numericTable <= maxTable) {
            return true;
          }
          console.warn(`Table ${numericTable} exceeds max configured table count ${maxTable}`);
          return false;
        }
        // If no settings found, allow the order (degraded mode)
        return true;
      } catch (repoErr) {
        console.error('Repository error during table validation:', repoErr);
        return true;
      }
    }
  } catch (err) {
    console.error('Table existence validation error:', err);
    // On any error, allow the order to proceed (degraded mode, prevents complete blockage)
    return true;
  }
}

export type UpdateCustomerInfoResult =
  | { success: true; dbPersisted?: boolean; order: any; message: string; error?: undefined }
  | { success: false; error: string; order?: undefined; message?: undefined };

/**
 * Renames or tags an active client order (e.g. from "Client 2" to "Rahul" or "Seat 2").
 */
export async function updateOrderCustomerInfo(
  orderId: string,
  customerName: string,
  customerPhone?: string,
  waiterName?: string
): Promise<UpdateCustomerInfoResult> {
  await assertAdminSession();
  const cleanOrderId = String(orderId || '').trim();
  const cleanName = String(customerName || '').trim();
  if (!cleanOrderId) {
    return { success: false, error: 'Order ID is required' };
  }

  return await ordersLock.runExclusive(async () => {
    const orders = await getOrders(true);
    const order = orders.find((o: any) => {
      if (!o?.id) return false;
      const oid = String(o.id).trim().toUpperCase();
      const cid = cleanOrderId.toUpperCase();
      return oid === cid || oid === `ORD-${cid}` || cid === `ORD-${oid}`;
    });

    if (!order) {
      return { success: false, error: 'Order not found' };
    }

    order.customerName = cleanName || 'Guest';
    if (customerPhone !== undefined) {
      order.customerPhone = String(customerPhone).trim();
    }
    if (waiterName !== undefined) {
      order.waiterName = String(waiterName).trim() || undefined;
    }
    order.updatedAt = Date.now();

    await saveOrders(orders, [order]);

    revalidatePath('/admin');
    revalidatePath('/admin/pos');
    revalidatePath('/admin/orders');

    return {
      success: true,
      dbPersisted: true,
      order,
      message: `Client renamed to "${order.customerName}" successfully!`,
    };
  });
}

export type SettleMultipleResult =
  | { success: true; dbPersisted?: boolean; settledCount: number; orderIds: string[]; invoiceNos: string[]; totalAmount: number; message: string; error?: undefined }
  | { success: false; error: string; settledCount?: undefined; orderIds?: undefined; invoiceNos?: undefined; totalAmount?: undefined; message?: undefined };

/**
 * Settles multiple orders together (e.g., all clients at the same table paying together).
 * Supports Cash, UPI, Card, or Split.
 */
export async function settleMultipleOrders(
  orderIds: string[],
  paymentMode: PaymentMethod = 'Cash',
  splitPayment?: { cashAmount?: number; upiAmount?: number; cardAmount?: number }
): Promise<SettleMultipleResult> {
  await assertAdminSession();
  if (!Array.isArray(orderIds) || orderIds.length === 0) {
    return { success: false, error: 'At least one order ID is required.' };
  }

  return await ordersLock.runExclusive(async () => {
    const orders = await getOrders(true);
    const timestamp = Date.now();
    const settledIds: string[] = [];
    const invoiceNos: string[] = [];
    let combinedTotal = 0;

    const targetOrderSet = new Set(orderIds.map(id => String(id).toUpperCase().replace(/^ORD-/, '')));

    for (const order of orders) {
      if (!order || order.status === 'Cancelled' || order.isSettled) continue;
      const cleanOid = String(order.id).toUpperCase().replace(/^ORD-/, '');
      if (targetOrderSet.has(cleanOid)) {
        order.isSettled = true;
        order.settledAt = timestamp;
        order.status = 'Completed';
        order.paymentMode = paymentMode;
        if (paymentMode === 'Split' && splitPayment) {
          order.splitPayment = splitPayment;
        }
        order.updatedAt = timestamp;
        if (!order.invoiceNo) {
          order.invoiceNo = await getNextInvoiceNumber();
        }
        settledIds.push(order.id);
        invoiceNos.push(order.invoiceNo);
        combinedTotal += (Number(order.totalAmount) || 0);
      }
    }

    if (settledIds.length === 0) {
      return { success: false, error: 'No active unsettled orders found matching the provided IDs.' };
    }

    const changedOrders = orders.filter((o) => settledIds.includes(o.id));
    await saveOrders(orders, changedOrders.length > 0 ? changedOrders : undefined);

    revalidatePath('/admin');
    revalidatePath('/admin/pos');
    revalidatePath('/admin/orders');

    return {
      success: true,
      dbPersisted: true,
      settledCount: settledIds.length,
      orderIds: settledIds,
      invoiceNos,
      totalAmount: combinedTotal,
      message: `Successfully settled ${settledIds.length} client bill(s) totaling ₹${combinedTotal} (${paymentMode}).`,
    };
  });
}

export type ClearTableResult =
  | { success: true; dbPersisted?: boolean; clearedCount: number; clearedOrderIds: string[]; message: string; error?: undefined }
  | { success: false; error: string; clearedCount?: undefined; clearedOrderIds?: undefined; message?: undefined };

export type ClearClientResult =
  | { success: true; dbPersisted?: boolean; order: any; message: string; error?: undefined }
  | { success: false; error: string; order?: undefined; message?: undefined };

/**
 * Clears an entire dining table by settling all active unsettled orders on that table.
 * Vacates the table immediately.
 */
export async function clearTableOrders(
  tableNumber: string,
  paymentMode: PaymentMethod = 'Cash',
  splitPayment?: { cashAmount?: number; upiAmount?: number; cardAmount?: number }
): Promise<ClearTableResult> {
  await assertAdminSession();
  const cleanTable = String(tableNumber || '').trim();
  const normalizeTable = (tbl: any): string => {
    if (!tbl) return '';
    return String(tbl).trim().toLowerCase().replace(/^(table|tbl|t)\s*[-_:]*\s*/i, '').trim();
  };
  const targetNorm = normalizeTable(cleanTable);
  if (!targetNorm) {
    return { success: false, error: 'Valid table number is required to clear table.' };
  }

  return await ordersLock.runExclusive(async () => {
    const orders = await getOrders(true);
    const timestamp = Date.now();
    const clearedOrderIds: string[] = [];

    for (const order of orders) {
      if (!order || order.status === 'Cancelled' || order.isSettled) continue;
      if (normalizeTable(order.tableNumber) === targetNorm) {
        order.isSettled = true;
        order.settledAt = timestamp;
        order.status = 'Completed';
        order.paymentMode = paymentMode;
        order.businessDateKey = getBusinessDateKey(timestamp);
        if (paymentMode === 'Split' && splitPayment) {
          order.splitPayment = splitPayment;
        }
        order.updatedAt = timestamp;
        if (!order.invoiceNo) {
          order.invoiceNo = await getNextInvoiceNumber();
        }
        clearedOrderIds.push(order.id);
      }
    }

    if (clearedOrderIds.length > 0) {
      const changedOrders = orders.filter((o) => clearedOrderIds.includes(o.id));
      await saveOrders(orders, changedOrders.length > 0 ? changedOrders : undefined);
      revalidatePath('/admin');
      revalidatePath('/admin/pos');
      revalidatePath('/admin/orders');
    }

    return {
      success: true,
      dbPersisted: true,
      clearedCount: clearedOrderIds.length,
      clearedOrderIds,
      message: clearedOrderIds.length > 0
        ? `Table ${cleanTable} cleared successfully (${clearedOrderIds.length} client bill(s) settled via ${paymentMode}).`
        : `Table ${cleanTable} has no active orders to clear.`,
    };
  });
}

/**
 * Clears / settles a specific client bill on a table.
 * Frees that client's seat while preserving any other clients at the same table.
 */
export async function clearClientOrder(
  orderId: string,
  paymentMode: PaymentMethod = 'Cash',
  splitPayment?: { cashAmount?: number; upiAmount?: number; cardAmount?: number }
): Promise<ClearClientResult> {
  await assertAdminSession();
  const cleanOrderId = String(orderId || '').trim();
  if (!cleanOrderId) {
    return { success: false, error: 'Order ID is required to clear client order.' };
  }

  return await ordersLock.runExclusive(async () => {
    const orders = await getOrders(true);
    const order = orders.find((o: any) => {
      if (!o?.id) return false;
      const oid = String(o.id).trim().toUpperCase();
      const cid = cleanOrderId.toUpperCase();
      return oid === cid || oid === `ORD-${cid}` || cid === `ORD-${oid}`;
    });

    if (!order) {
      return { success: false, error: 'Order not found' };
    }

    const timestamp = Date.now();
    order.isSettled = true;
    order.settledAt = timestamp;
    order.status = 'Completed';
    order.paymentMode = paymentMode;
    order.businessDateKey = getBusinessDateKey(timestamp);
    if (paymentMode === 'Split' && splitPayment) {
      order.splitPayment = splitPayment;
    }
    order.updatedAt = timestamp;
    if (!order.invoiceNo) {
      order.invoiceNo = await getNextInvoiceNumber();
    }

    await saveOrders(orders, [order]);

    revalidatePath('/admin');
    revalidatePath('/admin/pos');
    revalidatePath('/admin/orders');

    const clientLabel = order.customerName ? `${order.customerName} (Order: ${order.id})` : `Order: ${order.id}`;
    const invLabel = order.invoiceNo ? ` [Inv: #${order.invoiceNo}]` : '';
    return {
      success: true,
      dbPersisted: true,
      order,
      message: `Client ${clientLabel} cleared & settled successfully (${order.paymentMode})${invLabel}.`,
    };
  });
}

export async function syncOfflineOrders(offlineOrders: any[]) {
  await assertAdminSession();
  if (!Array.isArray(offlineOrders) || offlineOrders.length === 0) {
    return { success: true, dbPersisted: true, syncedIds: [], alreadyExistsIds: [], errors: [] };
  }

  await maybeCheckAutoResetShift();

  const syncedIds: string[] = [];
  const alreadyExistsIds: string[] = [];
  const errors: string[] = [];
  const redisSyncedOrders: any[] = [];

  return await ordersLock.runExclusive(async () => {
    const orders = await getOrdersInternal(true);
    let ordersModified = false;

    for (const rawOrder of offlineOrders) {
      if (!rawOrder || typeof rawOrder !== 'object') continue;

      const idempotencyKey = String(rawOrder.idempotencyKey || rawOrder.id || '').trim();
      const orderId = String(rawOrder.id || `ORD-OFF-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`).trim();

      const existingIdx = orders.findIndex(
        (o: any) =>
          (idempotencyKey && (o.idempotencyKey === idempotencyKey || (Array.isArray(o.idempotencyKeys) && o.idempotencyKeys.includes(idempotencyKey)))) ||
          String(o.id).toUpperCase() === orderId.toUpperCase()
      );

      if (existingIdx !== -1) {
        const existing = orders[existingIdx];
        const hasExactKey =
          idempotencyKey &&
          (existing.idempotencyKey === idempotencyKey ||
            (Array.isArray(existing.idempotencyKeys) && existing.idempotencyKeys.includes(idempotencyKey)));

        // If this offline payload has a new state mutation (e.g. settled or updated items) with a different key, merge it!
        const incomingUpdatedAt = Number(rawOrder.updatedAt || rawOrder.settledAt || rawOrder.createdAt || 0);
        const existingUpdatedAt = Number(existing.updatedAt || existing.createdAt || 0);
        const isNewerMutation =
          !hasExactKey &&
          ((Boolean(rawOrder.isSettled) && !existing.isSettled) ||
            rawOrder.status === 'Cancelled' ||
            incomingUpdatedAt >= existingUpdatedAt);

        if (!isNewerMutation) {
          alreadyExistsIds.push(orderId);
          continue;
        }

        const mergedOrder = {
          ...existing,
          ...rawOrder,
          id: existing.id,
          invoiceNo:
            existing.invoiceNo && !String(existing.invoiceNo).startsWith('INV-OFF-')
              ? existing.invoiceNo
              : rawOrder.invoiceNo && !String(rawOrder.invoiceNo).startsWith('INV-OFF-')
                ? rawOrder.invoiceNo
                : await getNextInvoiceNumber(),
          idempotencyKeys: Array.from(
            new Set([
              ...(Array.isArray(existing.idempotencyKeys) ? existing.idempotencyKeys : existing.idempotencyKey ? [existing.idempotencyKey] : []),
              ...(idempotencyKey ? [idempotencyKey] : []),
            ])
          ),
          updatedAt: Math.max(Date.now(), incomingUpdatedAt),
          isOfflineSync: true,
          syncedAt: Date.now(),
        };
        orders[existingIdx] = mergedOrder;
        ordersModified = true;
        syncedIds.push(orderId);
        redisSyncedOrders.push(mergedOrder);
        continue;
      }

      const sanitizedItems = Array.isArray(rawOrder.items)
        ? rawOrder.items.slice(0, 100).map((item: any) => ({
          id: item.id ?? undefined,
          name: String(item.name || 'Item').slice(0, 100),
          price: Math.max(0, Number(item.price) || 0),
          quantity: Math.max(1, Math.min(99, Math.floor(Number(item.quantity) || 1))),
          dietary: item.dietary ? String(item.dietary).slice(0, 30) : undefined,
          notes: item.notes ? String(item.notes).slice(0, 200) : undefined,
        }))
        : [];

      if (sanitizedItems.length === 0) {
        errors.push(`Order ${orderId} has empty items`);
        continue;
      }

      const replaySettings = await getSettings();
      const replayTaxRate = Number(
        rawOrder.taxRatePercent
        ?? replaySettings?.taxRatePercent
        ?? replaySettings?.gstRatePercent
        ?? replaySettings?.gstRate
        ?? 5
      );
      const replayMenuTotalPaise = sanitizedItems.reduce(
        (acc: number, item: any) => acc + Math.round(item.price * 100) * item.quantity,
        0,
      );
      const replayDiscountPaise = Math.round(
        Math.min(replayMenuTotalPaise, Math.max(0, Number(rawOrder.discountAmount) || 0) * 100),
      );
      const replayCalculation = calculateBill({
        menuTotalPaise: replayMenuTotalPaise,
        discountPaise: replayDiscountPaise,
        taxRatePercent: Number.isFinite(replayTaxRate) ? replayTaxRate : 5,
        taxExempt: Number(replayTaxRate) <= 0,
        isTakeaway: String(rawOrder.orderType || '').toLowerCase() === 'takeaway',
        packingFeeEnabled: String(rawOrder.orderType || '').toLowerCase() === 'takeaway',
      });
      const replayPackingPaise = replayCalculation.packingChargePaise;
      const totalAmount = paiseToRupees(replayCalculation.grandTotalPaise);

      const cleanTable = String(rawOrder.tableNumber || 'Takeaway').trim().slice(0, 50);
      const cleanCustomerName = String(rawOrder.customerName || 'Guest').trim().slice(0, 60);

      let finalInvoiceNo = rawOrder.invoiceNo ? String(rawOrder.invoiceNo).trim() : '';
      const isTemporaryOffline = finalInvoiceNo.startsWith('INV-OFF-');
      const finalInvoiceUpper = finalInvoiceNo ? String(finalInvoiceNo).toUpperCase() : '';

      // Check for duplicate invoice against in-memory orders
      const isDuplicateInMemory = Boolean(
        finalInvoiceUpper && !isTemporaryOffline &&
        orders.some((o: any) => o.invoiceNo && String(o.invoiceNo).toUpperCase() === finalInvoiceUpper)
      );

      // For robustness, also verify against distributed counter if available
      // This ensures no other process allocated an invoice for this sequence number
      let isDuplicateOnServer = isDuplicateInMemory;
      const hasDistributedStore = Boolean(redis) || isMongoConfigured();

      if (!isDuplicateInMemory && finalInvoiceUpper && !isTemporaryOffline) {
        if (hasDistributedStore) {
          // Use invoiceMutex for distributed-safe validation
          isDuplicateOnServer = await invoiceMutex.runExclusive(async () => {
            // Double-check in-memory within mutex
            if (orders.some((o: any) => o.invoiceNo && String(o.invoiceNo).toUpperCase() === finalInvoiceUpper)) {
              return true;
            }

            // Parse the invoice sequence and check if it's already been allocated
            const businessDateKey = getBusinessDateKey();
            const parsedSeq = parseInvoiceSequenceCore(finalInvoiceUpper, businessDateKey);
            if (parsedSeq > 0) {
              // Check Redis counter
              if (redis) {
                try {
                  const counterKey = `${getRedisPrefix()}:invoice_sequence:${businessDateKey}`;
                  const counterVal = await redis.get(counterKey);
                  const counterNum = parseInt(counterVal || '0', 10);
                  // If counter is at or past this sequence, it was already allocated
                  if (counterNum >= parsedSeq) {
                    return true;
                  }
                  // Ensure counter is seeded to at least the parsed sequence
                  if (counterNum < parsedSeq) {
                    await redis.set(counterKey, parsedSeq.toString());
                  }
                } catch {
                  // Redis error - fall back to in-memory check
                }
              }

              // Check MongoDB counter
              if (isMongoConfigured()) {
                try {
                  const db = await getMongoDb();
                  if (db) {
                    const counterDoc = await db.collection('counters').findOne(
                      { outletId: getActiveOutletId(), name: `invoice_sequence_${businessDateKey}` },
                      { projection: { seq: 1 } }
                    );
                    const counterNum = counterDoc?.seq || 0;
                    if (counterNum >= parsedSeq) {
                      return true;
                    }
                    // Ensure counter is seeded to at least the parsed sequence
                    if (counterNum < parsedSeq) {
                      await db.collection('counters').updateOne(
                        { outletId: getActiveOutletId(), name: `invoice_sequence_${businessDateKey}` },
                        { $max: { seq: parsedSeq } },
                        { upsert: true }
                      );
                    }
                  }
                } catch {
                  // MongoDB error - fall back to in-memory check
                }
              }
            }

            return false;
          });
        }
        // If no distributed store, just use in-memory check (already set as isDuplicateInMemory)
      }

      // Reconcile GST invoice number:
      // If missing, temporary offline, or colliding with an existing server invoice:
      // Allocate the guaranteed-unique sequential canonical official invoice number
      if (!finalInvoiceNo || isTemporaryOffline || isDuplicateOnServer) {
        finalInvoiceNo = await getNextInvoiceNumber();
      }

      const orderCreatedAt = Number(rawOrder.createdAt) || Date.now();
      const isCompleted = String(rawOrder.status || '').trim().toLowerCase() === 'completed';
      const isSettled = Boolean(rawOrder.isSettled || isCompleted);

      const newOrder = {
        ...rawOrder,
        id: orderId,
        invoiceNo: finalInvoiceNo,
        offlineInvoiceNo: rawOrder.invoiceNo || undefined,
        items: sanitizedItems,
        subtotal: typeof rawOrder.subtotal === 'number'
          ? rawOrder.subtotal
          : paiseToRupees(replayCalculation.taxableBasePaise),
        discountAmount: typeof rawOrder.discountAmount === 'number'
          ? rawOrder.discountAmount
          : paiseToRupees(replayDiscountPaise),
        taxRatePercent: replayCalculation.taxPaise > 0 ? replayTaxRate : 0,
        taxAmount: typeof rawOrder.taxAmount === 'number'
          ? rawOrder.taxAmount
          : paiseToRupees(replayCalculation.taxPaise),
        packingCharge: typeof rawOrder.packingCharge === 'number'
          ? rawOrder.packingCharge
          : paiseToRupees(replayPackingPaise),
        roundOff: typeof rawOrder.roundOff === 'number'
          ? rawOrder.roundOff
          : paiseToRupees(replayCalculation.roundOffPaise),
        totalAmount: typeof rawOrder.totalAmount === 'number'
          ? rawOrder.totalAmount
          : totalAmount,
        tableNumber: cleanTable,
        customerName: cleanCustomerName,
        status: rawOrder.status || 'New',
        isSettled,
        settledAt: isSettled ? (Number(rawOrder.settledAt) || orderCreatedAt) : undefined,
        businessDateKey: rawOrder.businessDateKey || getBusinessDateKey(orderCreatedAt),
        createdAt: orderCreatedAt,
        idempotencyKey,
        idempotencyKeys: idempotencyKey ? [idempotencyKey] : [],
        isOfflineSync: true,
        syncedAt: Date.now(),
      };

      orders.unshift(newOrder);
      ordersModified = true;
      syncedIds.push(orderId);
      redisSyncedOrders.push(newOrder);
    }

    if (ordersModified) {
      const newlySynced = orders.filter((o) => syncedIds.includes(o.id));
      // Save to primary database FIRST; throws explicitly if DB write fails
      await saveOrders(orders, newlySynced.length > 0 ? newlySynced : undefined);
      if (redis) {
        try {
          const multi = redis.multi();
          for (const syncedOrd of redisSyncedOrders) {
            if (syncedOrd.idempotencyKey) {
              multi.hset(`${getRedisPrefix()}:idempotency`, syncedOrd.idempotencyKey, syncedOrd.id);
            }
          }
          multi.set(latestOrderTimeKey(), Date.now().toString());
          await multi.exec();
        } catch (rErr) {
          console.error('Redis idempotency update error after offline sync:', rErr);
        }
      }
    }

    revalidatePath('/admin');
    revalidatePath('/admin/orders');
    revalidatePath('/admin/pos');

    return {
      success: true,
      dbPersisted: true,
      syncedIds,
      alreadyExistsIds,
      errors,
    };
  });
}

export async function syncOfflineStatusUpdates(statusUpdates: any[]) {
  await assertAdminSession();
  if (!Array.isArray(statusUpdates) || statusUpdates.length === 0) {
    return { success: true, dbPersisted: true, syncedIds: [], errors: [] };
  }

  const syncedIds: string[] = [];
  const errors: string[] = [];
  const modifiedOrderIds = new Set<string>();

  await ordersLock.runExclusive(async () => {
    const orders = await getOrdersInternal(true);
    let modified = false;

    for (const update of statusUpdates) {
      if (!update?.orderId || !update?.status) continue;
      const cleanId = String(update.orderId).trim().toUpperCase();
      const index = orders.findIndex((o: any) => {
        if (!o?.id) return false;
        const oid = String(o.id).trim().toUpperCase();
        return oid === cleanId || oid === `ORD-${cleanId}` || cleanId === `ORD-${oid}`;
      });

      if (index !== -1) {
        const currentUpdated = orders[index].updatedAt || orders[index].createdAt || 0;
        if (!update.timestamp || update.timestamp >= currentUpdated) {
          orders[index].status = update.status;
          orders[index].updatedAt = update.timestamp || Date.now();
          if (update.status === 'Cancelled') {
            const reason = String(update.reason || 'Cancelled by staff').trim();
            orders[index].isSettled = true;
            orders[index].cancelledAt = update.timestamp || Date.now();
            orders[index].cancelReason = reason;
            orders[index].pendingKotBatch = null;
            if (Array.isArray(orders[index].items)) {
              orders[index].items.forEach((it: any) => {
                it.isVoided = true;
                if (!it.voidReason) it.voidReason = reason;
              });
            }
          }
          modifiedOrderIds.add(orders[index].id);
          modified = true;
        }
        syncedIds.push(update.id);
      } else {
        syncedIds.push(update.id);
      }
    }

    if (modified) {
      const updatedOrders = orders.filter((o) => modifiedOrderIds.has(o.id));
      await saveOrders(orders, updatedOrders.length > 0 ? updatedOrders : undefined);
    }
  });

  revalidatePath('/admin');
  revalidatePath('/admin/orders');
  revalidatePath('/admin/pos');
  revalidatePath('/order-status');
  return { success: true, dbPersisted: true, syncedIds, errors };
}

/**
 * Standardized offline mutation replay handler.
 * Executes queued settlements, running-order updates, cancellations, transfers, and merges in strict FIFO order.
 */
export async function syncOfflineMutations(mutations: any[]) {
  await assertAdminSession();
  if (!Array.isArray(mutations) || mutations.length === 0) {
    return { success: true, dbPersisted: true, syncedIds: [], errors: [] };
  }

  const syncedIds: string[] = [];
  const errors: string[] = [];
  const modifiedOrderIds = new Set<string>();

  await ordersLock.runExclusive(async () => {
    const orders = await getOrdersInternal(true);
    let modified = false;

    const findOrderById = (targetId: string) => {
      const cid = String(targetId || '').trim().toUpperCase();
      return orders.find((o: any) => {
        if (!o?.id) return false;
        const oid = String(o.id).trim().toUpperCase();
        return oid === cid || oid === `ORD-${cid}` || cid === `ORD-${oid}`;
      });
    };

    const normalizeTable = (tbl: any): string => {
      if (!tbl) return '';
      return String(tbl).trim().toLowerCase().replace(/^(table|tbl|t)\s*[-_:]*\s*/i, '').trim();
    };

    const sorted = [...mutations].sort((a, b) => (Number(a?.timestamp) || 0) - (Number(b?.timestamp) || 0));

    for (const mut of sorted) {
      if (!mut?.id || !mut?.type) continue;
      const mutKey = String(mut.idempotencyKey || mut.id);
      const payload = mut.payload || {};
      const ts = Number(mut.timestamp) || Date.now();

      try {
        if (mut.type === 'settle_order') {
          const order = findOrderById(payload.orderId);
          if (!order) {
            syncedIds.push(mut.id);
            continue;
          }
          if (Array.isArray(order.idempotencyKeys) && order.idempotencyKeys.includes(mutKey)) {
            syncedIds.push(mut.id);
            continue;
          }
          const incomingSettlement = {
            paymentMode: payload.paymentMode,
            totalAmount: Number(payload.updatedData?.totalAmount ?? order.totalAmount),
            splitPayment: payload.splitPayment,
          };
          if (order.isSettled && detectPaymentConflict(order, incomingSettlement)) {
            order.conflictStatus = 'Quarantined';
            order.conflictEvents = Array.isArray(order.conflictEvents)
              ? [...order.conflictEvents, {
                source: 'offline-mutation',
                mutationId: mut.id,
                existing: {
                  paymentMode: order.paymentMode,
                  totalAmount: order.totalAmount,
                  splitPayment: order.splitPayment,
                },
                incoming: incomingSettlement,
                detectedAt: ts,
              }]
              : [{
                source: 'offline-mutation',
                mutationId: mut.id,
                existing: {
                  paymentMode: order.paymentMode,
                  totalAmount: order.totalAmount,
                  splitPayment: order.splitPayment,
                },
                incoming: incomingSettlement,
                detectedAt: ts,
              }];
            modifiedOrderIds.add(order.id);
            modified = true;
            syncedIds.push(mut.id);
            continue;
          }
          if (payload.updatedData) {
            if (Array.isArray(payload.updatedData.items) && payload.updatedData.items.length > 0) {
              order.items = payload.updatedData.items;
            }
            if (typeof payload.updatedData.subtotal === 'number') order.subtotal = Math.max(0, payload.updatedData.subtotal);
            if (typeof payload.updatedData.discountAmount === 'number') order.discountAmount = Math.max(0, payload.updatedData.discountAmount);
            if (typeof payload.updatedData.packingCharge === 'number') order.packingCharge = Math.max(0, payload.updatedData.packingCharge);
            if (typeof payload.updatedData.taxAmount === 'number') order.taxAmount = Math.max(0, payload.updatedData.taxAmount);
            if (typeof payload.updatedData.roundOff === 'number') order.roundOff = payload.updatedData.roundOff;
            if (typeof payload.updatedData.totalAmount === 'number') order.totalAmount = Math.max(0, Math.round(payload.updatedData.totalAmount));
            if (payload.updatedData.waiterName !== undefined) order.waiterName = String(payload.updatedData.waiterName).trim() || undefined;
            if (payload.updatedData.customerName !== undefined) order.customerName = String(payload.updatedData.customerName).trim() || order.customerName;
          }

          order.paymentMode = payload.paymentMode || order.paymentMode || 'Cash';
          if (order.paymentMode === 'Split' && payload.splitPayment) {
            order.splitPayment = payload.splitPayment;
          }
          const shift = getBusinessDateKey(ts);
          order.businessDateKey = shift;
          order.settledBusinessDateKey = shift;
          order.isSettled = true;
          order.settledAt = ts;
          order.status = 'Completed';
          order.updatedAt = Math.max(ts, Number(order.updatedAt) || 0);
          if (!order.invoiceNo || String(order.invoiceNo).startsWith('INV-OFF-')) {
            const customInv = payload.customInvoiceNo;
            const isCustomValid =
              customInv &&
              !String(customInv).startsWith('INV-OFF-') &&
              !orders.some((o: any) => o.id !== order.id && o.invoiceNo && String(o.invoiceNo).toUpperCase() === String(customInv).toUpperCase());
            order.invoiceNo = isCustomValid ? customInv : await getNextInvoiceNumber();
          }
          order.idempotencyKeys = Array.from(new Set([...(Array.isArray(order.idempotencyKeys) ? order.idempotencyKeys : []), mutKey]));
          modifiedOrderIds.add(order.id);
          modified = true;
          syncedIds.push(mut.id);
        } else if (mut.type === 'settle_multiple') {
          const orderIds: string[] = Array.isArray(payload.orderIds) ? payload.orderIds : [];
          const targetSet = new Set(orderIds.map((id) => String(id).toUpperCase().replace(/^ORD-/, '')));
          for (const order of orders) {
            if (!order || order.status === 'Cancelled') continue;
            const cleanOid = String(order.id).toUpperCase().replace(/^ORD-/, '');
            if (targetSet.has(cleanOid)) {
              if (!order.isSettled) {
                order.isSettled = true;
                order.settledAt = ts;
                order.status = 'Completed';
                order.paymentMode = payload.paymentMode || 'Cash';
                if (order.paymentMode === 'Split' && payload.splitPayment) {
                  order.splitPayment = payload.splitPayment;
                }
                order.updatedAt = Math.max(ts, Number(order.updatedAt) || 0);
                if (!order.invoiceNo || String(order.invoiceNo).startsWith('INV-OFF-')) {
                  order.invoiceNo = await getNextInvoiceNumber();
                }
                modifiedOrderIds.add(order.id);
                modified = true;
              }
            }
          }
          syncedIds.push(mut.id);
        } else if (mut.type === 'update_running') {
          const order = findOrderById(payload.orderId);
          if (!order || order.isSettled) {
            syncedIds.push(mut.id);
            continue;
          }
          if (Array.isArray(order.idempotencyKeys) && order.idempotencyKeys.includes(mutKey)) {
            syncedIds.push(mut.id);
            continue;
          }
          const u = payload.updatedData || {};
          if (Array.isArray(u.items)) order.items = u.items;
          if (typeof u.subtotal === 'number') order.subtotal = u.subtotal;
          if (typeof u.discountAmount === 'number') order.discountAmount = u.discountAmount;
          if (typeof u.packingCharge === 'number') order.packingCharge = u.packingCharge;
          if (typeof u.taxAmount === 'number') order.taxAmount = u.taxAmount;
          if (typeof u.roundOff === 'number') order.roundOff = u.roundOff;
          if (typeof u.totalAmount === 'number') order.totalAmount = u.totalAmount;
          if (u.waiterName !== undefined) order.waiterName = String(u.waiterName).trim() || undefined;
          if (u.customerName !== undefined) order.customerName = String(u.customerName).trim() || order.customerName;
          order.updatedAt = Math.max(ts, Number(order.updatedAt) || 0);
          if (order.status !== 'Ready') order.status = 'Preparing';
          order.idempotencyKeys = Array.from(new Set([...(Array.isArray(order.idempotencyKeys) ? order.idempotencyKeys : []), mutKey]));
          modifiedOrderIds.add(order.id);
          modified = true;
          syncedIds.push(mut.id);
        } else if (mut.type === 'status_update') {
          const order = findOrderById(payload.orderId);
          if (!order) {
            syncedIds.push(mut.id);
            continue;
          }
          const currentUpdated = Number(order.updatedAt || order.createdAt || 0);
          if (ts >= currentUpdated) {
            const normStatus = String(payload.status || '').trim();
            const isCancel = normStatus.toLowerCase() === 'cancelled' || normStatus.toLowerCase() === 'canceled';
            order.status = isCancel ? 'Cancelled' : normStatus;
            order.updatedAt = ts;
            if (isCancel) {
              const reason = String(payload.reason || 'Cancelled by staff').trim();
              order.isSettled = true;
              order.cancelledAt = ts;
              order.cancelReason = reason;
              order.pendingKotBatch = null;
              if (Array.isArray(order.items)) {
                order.items.forEach((it: any) => {
                  it.isVoided = true;
                  if (!it.voidReason) it.voidReason = reason;
                });
              }
            }
            modifiedOrderIds.add(order.id);
            modified = true;
          }
          syncedIds.push(mut.id);
        } else if (mut.type === 'transfer_table') {
          const order = findOrderById(payload.orderId);
          if (order && payload.targetTable) {
            order.tableNumber = String(payload.targetTable).trim();
            order.updatedAt = Math.max(ts, Number(order.updatedAt) || 0);
            if (Array.isArray(order.kotBatches)) {
              order.kotBatches = order.kotBatches.map((b: any) => ({ ...b, tableNumber: order.tableNumber }));
            }
            modifiedOrderIds.add(order.id);
            modified = true;
          }
          syncedIds.push(mut.id);
        } else if (mut.type === 'rename_client') {
          const order = findOrderById(payload.orderId);
          if (order) {
            order.customerName = String(payload.customerName || 'Guest').trim();
            if (payload.customerPhone !== undefined) order.customerPhone = String(payload.customerPhone).trim();
            if (payload.waiterName !== undefined) order.waiterName = String(payload.waiterName).trim() || undefined;
            order.updatedAt = Math.max(ts, Number(order.updatedAt) || 0);
            modifiedOrderIds.add(order.id);
            modified = true;
          }
          syncedIds.push(mut.id);
        } else if (mut.type === 'clear_table') {
          const targetNorm = normalizeTable(payload.tableNumber);
          for (const order of orders) {
            if (!order || order.status === 'Cancelled' || order.isSettled) continue;
            if (normalizeTable(order.tableNumber) === targetNorm) {
              order.isSettled = true;
              order.settledAt = ts;
              order.status = 'Completed';
              order.paymentMode = payload.paymentMode || 'Cash';
              if (order.paymentMode === 'Split' && payload.splitPayment) {
                order.splitPayment = payload.splitPayment;
              }
              order.updatedAt = ts;
              if (!order.invoiceNo || String(order.invoiceNo).startsWith('INV-OFF-')) {
                order.invoiceNo = await getNextInvoiceNumber();
              }
              modifiedOrderIds.add(order.id);
              modified = true;
            }
          }
          syncedIds.push(mut.id);
        } else {
          syncedIds.push(mut.id);
        }
      } catch (err: any) {
        errors.push(`Mutation ${mut.id} (${mut.type}): ${err?.message || 'Replay error'}`);
      }
    }

    if (modified) {
      const updatedOrders = orders.filter((o) => modifiedOrderIds.has(o.id));
      await saveOrders(orders, updatedOrders.length > 0 ? updatedOrders : undefined);
    }
  });

  revalidatePath('/admin');
  revalidatePath('/admin/orders');
  revalidatePath('/admin/pos');
  revalidatePath('/order-status');
  return { success: true, dbPersisted: true, syncedIds, errors };
}


export async function getOrderStatus(orderId: string, trackingToken?: string) {
  if (!orderId || typeof orderId !== 'string') {
    return { success: false, error: 'Order ID is required' };
  }
  try {
    const cleanId = orderId.trim();
    if (!cleanId) {
      return { success: false, error: 'Order ID cannot be empty' };
    }
    const upperId = cleanId.toUpperCase();

    // 1. High-Performance O(1) Instant In-Memory Lookup (within 6s TTL):
    // Skip stale memory cache when reading directly from local Electron SQLite
    // so Electron IPC updates (e.g. admin cancel) reflect immediately on the customer side.
    const electronDbPath = getElectronSqliteDbPath();
    const useDirectElectronSqlite = Boolean(electronDbPath && isServerSqliteAvailable(electronDbPath));
    let matchedOrder: any = null;
    if (!useDirectElectronSqlite && ordersMemoryCache?.ordersById && Date.now() - ordersMemoryCache.mtimeMs < 6000) {
      matchedOrder =
        ordersMemoryCache.ordersById.get(cleanId) ||
        ordersMemoryCache.ordersById.get(upperId) ||
        ordersMemoryCache.ordersById.get(`ORD-${upperId}`);
    }

    // 2. If not found in memory map, search live active orders
    if (!matchedOrder) {
      const orders = await getOrdersInternal(true);
      matchedOrder = orders.find((o: any) => {
        if (!o) return false;
        const oid = String(o.id || '').trim().toUpperCase();
        if (oid === upperId) return true;
        if (oid === `ORD-${upperId}`) return true;
        if (upperId.startsWith('ORD-') && oid === upperId.slice(4)) return true;
        if (o.invoiceNo && String(o.invoiceNo).trim().toUpperCase() === upperId) return true;
        return false;
      });
    }

    // 3. If not in active orders, query single document from MongoDB history archive or recent history
    if (!matchedOrder) {
      try {
        const outletId = getActiveOutletId();
        if (isMongoConfigured()) {
          const db = await getMongoDb();
          if (db) {
            const doc = await db.collection('orders_history').findOne({
              outletId,
              $or: [
                { id: cleanId },
                { id: upperId },
                { id: `ORD-${upperId}` },
                { invoiceNo: upperId },
              ],
            });
            if (doc) {
              const { _id, ...rest } = doc;
              matchedOrder = rest;
            }
          }
        }
        if (!matchedOrder) {
          const archived = await getArchivedOrdersInternal(50);
          matchedOrder = archived.find((o: any) => {
            if (!o) return false;
            const oid = String(o.id || '').trim().toUpperCase();
            if (oid === upperId) return true;
            if (oid === `ORD-${upperId}`) return true;
            if (upperId.startsWith('ORD-') && oid === upperId.slice(4)) return true;
            if (o.invoiceNo && String(o.invoiceNo).trim().toUpperCase() === upperId) return true;
            return false;
          });
        }
      } catch {
        // ignore
      }
    }

    if (!matchedOrder) {
      return { success: false, error: 'Order not found' };
    }
    const order = matchedOrder;
    const isAdmin = await isCurrentUserAdmin();
    const isOwner = Boolean(
      trackingToken && order.trackingToken && trackingToken === order.trackingToken
    );

    // Security: Only the verified order owner or authenticated POS staff can access receipt details
    if (!isAdmin && !isOwner) {
      return {
        success: false,
        error: 'Order verification token is required to view order details',
      };
    }

    return {
      success: true,
      order: {
        id: order.id,
        ...(isAdmin && order.invoiceNo ? { invoiceNo: order.invoiceNo } : {}),
        tableNumber: order.tableNumber || '',
        tokenNumber: order.tokenNumber || undefined,
        orderType: order.orderType || (String(order.tableNumber || '').toLowerCase().includes('takeaway') ? 'Takeaway' : 'Dine-In'),
        customerName: order.customerName || undefined,
        status: order.status || 'New',
        createdAt: order.createdAt || Date.now(),
        updatedAt: order.updatedAt || order.createdAt || Date.now(),
        items: (order.items || []).map((item: any) => ({
          id: item.id,
          name: item.name,
          price: item.price,
          quantity: item.quantity,
          dietary: item.dietary,
          notes: item.notes,
          batchNumber: item.batchNumber,
          isPromoFree: item.isPromoFree,
        })),
        promotion: order.promotion || undefined,
        totalAmount: order.totalAmount || 0,
        subtotal: order.subtotal || order.totalAmount || 0,
        discountAmount: order.discountAmount || 0,
        packingCharge: order.packingCharge || 0,
        taxAmount: order.taxAmount || 0,
        roundOff: order.roundOff || 0,
        paymentMode: order.paymentMode || undefined,
        kotPrintCount: order.kotPrintCount || 0,
        printCount: order.printCount || 0,
        kotBatches: isAdmin
          ? (order.kotBatches || undefined)
          : (Array.isArray(order.kotBatches)
              ? order.kotBatches.map(({ invoiceNo: _inv, ...rest }: any) => rest)
              : undefined),
        isMerged: order.isMerged || (Array.isArray(order.kotBatches) && order.kotBatches.length > 1),
        totalRounds: order.totalRounds || (Array.isArray(order.kotBatches) ? order.kotBatches.length : 1),
        hasAddons: order.hasAddons || false,
        deviceId: order.deviceId || undefined,
        cancelReason: order.cancelReason || undefined,
        cancelledAt: order.cancelledAt || undefined,
        isSettled: Boolean(order.isSettled),
        isOwner,
      },
    };
  } catch (err: any) {
    return { success: false, error: err.message || 'Failed to fetch order status' };
  }
}

/**
 * Searches orders across both active operational memory and historical archive.
 * Guarantees cashiers and managers can find and reprint past orders even from days ago.
 */
export async function searchOrdersAcrossHistory(query: string, limit = 50): Promise<any[]> {
  await assertAdminSession();
  const cleanQ = String(query || '').trim().toLowerCase();
  const activeOrders = await getOrdersInternal(true, false);

  if (!cleanQ) {
    return activeOrders.slice(0, limit);
  }

  const archiveFetchLimit = Math.min(500, Math.max(100, limit * 5));
  const archivedOrders = await getArchivedOrdersInternal(archiveFetchLimit);

  const all = [...activeOrders, ...archivedOrders];
  const seenIds = new Set<string>();
  const results: any[] = [];

  for (const o of all) {
    if (!o?.id || seenIds.has(o.id)) continue;
    seenIds.add(o.id);

    const matchId = String(o.id).toLowerCase().includes(cleanQ);
    const matchInv = o.invoiceNo && String(o.invoiceNo).toLowerCase().includes(cleanQ);
    const matchTable = o.tableNumber && String(o.tableNumber).toLowerCase().includes(cleanQ);
    const matchCustomer = o.customerName && String(o.customerName).toLowerCase().includes(cleanQ);
    if (matchId || matchInv || matchTable || matchCustomer) {
      results.push(o);
    }
    if (results.length >= limit) break;
  }

  return results;
}

let latestOrderTimestampCache: { ts: string; fetchedAt: number } | null = null;

export async function getLatestOrderTimestamp() {
  if (redis) {
    try {
      const time = await redis.get(latestOrderTimeKey());
      return time || '0';
    } catch {
      // fallback
    }
  }
  if (isMongoConfigured()) {
    if (latestOrderTimestampCache && Date.now() - latestOrderTimestampCache.fetchedAt < 1500) {
      return latestOrderTimestampCache.ts;
    }
    try {
      const db = await getMongoDb();
      if (db) {
        const doc = await db.collection('counters').findOne(
          { outletId: getActiveOutletId(), name: 'orders_last_updated' },
          { projection: { timestamp: 1 } }
        );
        if (doc?.timestamp) {
          const ts = String(doc.timestamp);
          latestOrderTimestampCache = { ts, fetchedAt: Date.now() };
          return ts;
        }
      }
    } catch {
      // fallback to memory/disk
    }
  }
  if (ordersMemoryCache) {
    return ordersMemoryCache.mtimeMs.toString();
  }
  try {
    const stats = await fs.stat(/*turbopackIgnore: true*/ getOrdersDbPath());
    return stats.mtimeMs.toString();
  } catch {
    return '0';
  }
}

export async function recordOrderPrint(orderId: string, type: 'kot' | 'bill') {
  try {
    await assertAdminSession();
  } catch {
    // Non-admin or POS device recording a completed print action
  }
  const now = Date.now();
  const outletId = getActiveOutletId();

  // Fast atomic partial update when MongoDB is primary: avoids loading/rewriting 500 orders
  // and protects kotBatches from being stripped by replaceOne on cold caches.
  if (isMongoConfigured()) {
    try {
      const db = await getMongoDb();
      if (db) {
        const updateDoc =
          type === 'bill'
            ? {
                $inc: { printCount: 1, billPrintCount: 1 },
                $set: { billPrinted: true, lastBillPrintedAt: now },
              }
            : {
                $inc: { kotPrintCount: 1 },
                $set: { kotPrinted: true, lastKotPrintedAt: now, pendingKotBatch: null },
              };
        await db.collection('orders_active').updateOne({ outletId, id: orderId }, updateDoc);

        if (ordersMemoryCache) {
          const cachedOrder = ordersMemoryCache.ordersById.get(orderId);
          if (cachedOrder) {
            if (type === 'bill') {
              cachedOrder.printCount = (cachedOrder.printCount || 0) + 1;
              cachedOrder.billPrintCount = (cachedOrder.billPrintCount || 0) + 1;
              cachedOrder.billPrinted = true;
              cachedOrder.lastBillPrintedAt = now;
            } else {
              cachedOrder.kotPrintCount = (cachedOrder.kotPrintCount || 0) + 1;
              cachedOrder.kotPrinted = true;
              cachedOrder.lastKotPrintedAt = now;
              cachedOrder.pendingKotBatch = null;
            }
          }
          ordersMemoryCache.mtimeMs = now;
        }
        latestOrderTimestampCache = { ts: now.toString(), fetchedAt: now };

        if (redis) {
          await redis.set(latestOrderTimeKey(), now.toString()).catch(() => {});
        } else {
          await db
            .collection('counters')
            .updateOne(
              { outletId, name: 'orders_last_updated' },
              { $set: { timestamp: now, updatedAt: new Date(now) } },
              { upsert: true }
            )
            .catch(() => {});
        }
        return { success: true, dbPersisted: true };
      }
    } catch (err) {
      console.warn('[MongoDB] Atomic recordOrderPrint fallback:', (err as Error)?.message);
    }
  }

  await ordersLock.runExclusive(async () => {
    const orders = await getOrdersInternal();
    const index = orders.findIndex((o: any) => o.id === orderId);
    if (index !== -1) {
      if (type === 'bill') {
        orders[index].printCount = (orders[index].printCount || 0) + 1;
        orders[index].billPrintCount = (orders[index].billPrintCount || 0) + 1;
        orders[index].billPrinted = true;
        orders[index].lastBillPrintedAt = now;
      } else {
        orders[index].kotPrintCount = (orders[index].kotPrintCount || 0) + 1;
        orders[index].kotPrinted = true;
        orders[index].lastKotPrintedAt = now;
        orders[index].pendingKotBatch = null;
      }
      await saveOrders(orders, [orders[index]]);
    }
  });
  return { success: true, dbPersisted: true };
}

const invoiceMutex = new AsyncMutex('invoice_sequence_lock');

function formatInvoiceNumberCore(businessDateKey: string, seq: number, prefix = 'CT'): string {
  const cleanPrefix = String(prefix || 'CT').replace(/[^A-Z0-9]/gi, '').toUpperCase().slice(0, 3) || 'CT';
  const parts = String(businessDateKey || '').split('-');
  const yymmdd = parts.length === 3
    ? `${parts[0].slice(-2)}${parts[1].padStart(2, '0')}${parts[2].padStart(2, '0')}`
    : getBusinessDateKey().replace(/-/g, '').slice(2);
  const numStr = String(Math.max(1, Math.floor(seq))).padStart(4, '0');
  return `${cleanPrefix}${yymmdd}-${numStr}`;
}

function parseInvoiceSequenceCore(inv: any, targetBusinessDate?: string): number {
  if (!inv) return 0;
  const s = String(inv).trim().toUpperCase();
  // Strictly ignore temporary offline numbers
  if (s.startsWith('INV-OFF-') || s.startsWith('ORD-')) return 0;

  // Match compact 13-char GST format CTYYMMDD-XXXX
  const compactMatch = s.match(/^[A-Z0-9]{2,3}(\d{6})-(\d+)$/);
  if (compactMatch) {
    if (targetBusinessDate) {
      const yy = compactMatch[1].slice(0, 2);
      const mm = compactMatch[1].slice(2, 4);
      const dd = compactMatch[1].slice(4, 6);
      if (`20${yy}-${mm}-${dd}` !== targetBusinessDate) return 0;
    }
    return parseInt(compactMatch[2], 10) || 0;
  }

  // Match legacy POS-YYYY-MM-DD-XXXX
  const posMatch = s.match(/^POS-(\d{4}-\d{2}-\d{2})-(\d+)$/);
  if (posMatch) {
    if (targetBusinessDate && posMatch[1] !== targetBusinessDate) return 0;
    return parseInt(posMatch[2], 10) || 0;
  }

  // Match legacy YY/MM/DD/XXXX
  const dateMatch = s.match(/^(\d{2})\/(\d{2})\/(\d{2})\/(\d+)$/);
  if (dateMatch) {
    if (targetBusinessDate) {
      const parts = targetBusinessDate.split('-');
      const expYy = (parts[0] || '').slice(-2);
      const expMm = (parts[1] || '').padStart(2, '0');
      const expDd = (parts[2] || '').padStart(2, '0');
      if (dateMatch[1] === expYy && dateMatch[2] === expMm && dateMatch[3] === expDd) {
        return parseInt(dateMatch[4], 10) || 0;
      }
      return 0;
    }
    return parseInt(dateMatch[4], 10) || 0;
  }

  // Legacy INV-XXX backward compatibility
  const legacyMatch = s.match(/^INV-(?:.*-)?(\d+)$/i);
  if (legacyMatch) {
    const num = parseInt(legacyMatch[1], 10);
    if (!isNaN(num) && num > 0 && num < 10000000) return num;
  }
  return 0;
}

export async function formatInvoiceNumber(businessDateKey: string, seq: number): Promise<string> {
  return formatInvoiceNumberCore(businessDateKey, seq);
}

export async function parseInvoiceSequence(inv: any, targetBusinessDate?: string): Promise<number> {
  return parseInvoiceSequenceCore(inv, targetBusinessDate);
}

let verifiedInvoiceSeedDate = '';

async function allocateNextInvoiceNumberInternal(): Promise<string> {
  return await invoiceMutex.runExclusive(async () => {
    const businessDateKey = getBusinessDateKey();
    const outletId = getActiveOutletId();

    // For Electron desktop, SQLite is the authoritative operational source of truth
    // and already handles atomic invoice allocation via the invoice_counters table.
    // Skip the cold seed + MongoDB/Redis paths to avoid bypassing SQLite's atomic guarantees.
    // Server Actions run in the main Electron process context, so we can use node:sqlite directly.
    const dbPath = getElectronSqliteDbPath();

    if (dbPath && isServerSqliteAvailable(dbPath)) {
      try {
        const result = getNextInvoiceFromSqlite(dbPath);
        if (result) {
          return result;
        }
        console.warn('[Electron] Failed to get next invoice from SQLite, falling back to cold seed path');
      } catch (sqliteErr) {
        console.warn('[Electron] SQLite invoice allocation error:', sqliteErr);
      }
    }

    // Fall through to the existing cold seed + distributed store logic
    const hasDistributedStore = Boolean(redis) || isMongoConfigured();

    // Always perform a cold seed fetch when entering a new business date,
    // regardless of distributed store status, to ensure we capture the
    // true maximum sequence from all sources including cached/stale data.
    const needsColdSeed = verifiedInvoiceSeedDate !== businessDateKey;

    let maxSeq = 0;
    if (needsColdSeed) {
      // Cold seed: fetch orders from all sources to determine the true max sequence.
      // Use forceRefresh=true to bypass the 6-second in-memory cache and get
      // the latest data from the primary data source (SQLite for Electron, MongoDB/Redis otherwise).
      const orders = await getOrdersInternal(true, true, true);
      for (const o of orders) {
        const num = parseInvoiceSequenceCore(o?.invoiceNo, businessDateKey);
        if (num > maxSeq) maxSeq = num;
      }

      // Check recent archive once per runtime shift to ensure continuous monotonically increasing invoice sequence
      try {
        const archived = await getArchivedOrdersInternal(50);
        for (const a of archived) {
          const num = parseInvoiceSequenceCore(a?.invoiceNo, businessDateKey);
          if (num > maxSeq) maxSeq = num;
        }
      } catch {
        // ignore
      }
    }

    let allocatedSeq = maxSeq + 1;

    // 1. Distributed Redis atomic increment if configured
    if (redis) {
      try {
        const counterKey = `${getRedisPrefix()}:invoice_sequence:${businessDateKey}`;
        if (needsColdSeed) {
          const current = await redis.get(counterKey);
          if (!current || parseInt(current, 10) < maxSeq) {
            await redis.set(counterKey, maxSeq.toString());
          }
          verifiedInvoiceSeedDate = businessDateKey;
        }
        const nextSeq = await redis.incr(counterKey);
        allocatedSeq = Math.max(Number(nextSeq) || 1, allocatedSeq);
        return formatInvoiceNumberCore(businessDateKey, allocatedSeq);
      } catch {
        // fallback - fall through to local computation
      }
    }

    // 2. Distributed MongoDB atomic increment if configured
    if (isMongoConfigured()) {
      try {
        const db = await getMongoDb();
        if (db) {
          if (needsColdSeed && maxSeq > 0) {
            await db.collection('counters').updateOne(
              { outletId, name: `invoice_sequence_${businessDateKey}` },
              { $max: { seq: maxSeq } },
              { upsert: true }
            );
          }
          const counterDoc = await db.collection('counters').findOneAndUpdate(
            { outletId, name: `invoice_sequence_${businessDateKey}` },
            { $inc: { seq: 1 } },
            { upsert: true, returnDocument: 'after' }
          );
          verifiedInvoiceSeedDate = businessDateKey;
          const mongoSeq = counterDoc?.value?.seq || (counterDoc as any)?.seq || 1;
          allocatedSeq = Math.max(Number(mongoSeq) || 1, allocatedSeq);
          return formatInvoiceNumberCore(businessDateKey, allocatedSeq);
        }
      } catch (mErr) {
        console.warn('[MongoDB] atomic invoice counter fallback:', mErr);
      }
    }

    // Local fallback: no distributed store, just use the computed maxSeq
    return formatInvoiceNumberCore(businessDateKey, allocatedSeq);
  });
}

/**
 * READ-ONLY preview of the next sequential invoice number.
 * NEVER increments invoice_counters — safe to call on page load/refresh!
 */
export async function peekNextInvoiceNumber(): Promise<string> {
  await assertAdminSession();
  const businessDateKey = getBusinessDateKey();
  const outletId = getActiveOutletId();

  const dbPath = getElectronSqliteDbPath();
  if (dbPath && isServerSqliteAvailable(dbPath)) {
    const peeked = peekNextInvoiceFromSqlite(dbPath);
    if (peeked) return peeked;
  }

  let maxSeq = 0;
  try {
    const orders = await getOrdersInternal(true, true, false);
    for (const o of orders) {
      const num = parseInvoiceSequenceCore(o?.invoiceNo, businessDateKey);
      if (num > maxSeq) maxSeq = num;
    }
  } catch { /* ignore */ }

  if (isMongoConfigured()) {
    try {
      const db = await getMongoDb();
      if (db) {
        const doc = await db.collection('counters').findOne({
          outletId,
          name: `invoice_sequence_${businessDateKey}`,
        });
        if (doc && typeof doc.seq === 'number' && doc.seq > maxSeq) {
          maxSeq = doc.seq;
        }
      }
    } catch { /* ignore */ }
  }

  if (redis) {
    try {
      const current = await redis.get(`${getRedisPrefix()}:invoice_sequence:${businessDateKey}`);
      const parsed = parseInt(current || '0', 10);
      if (!isNaN(parsed) && parsed > maxSeq) maxSeq = parsed;
    } catch { /* ignore */ }
  }

  return formatInvoiceNumberCore(businessDateKey, maxSeq + 1);
}

export async function getNextInvoiceNumber(): Promise<string> {
  await assertAdminSession();
  return await allocateNextInvoiceNumberInternal();
}

/**
 * Resets the invoice sequence counter in MongoDB Atlas, Redis, and local caches.
 * Strictly requires verified admin session.
 */
export async function resetInvoiceSequence(targetSeq: number = 0): Promise<{
  success: boolean;
  nextInvoiceNumber: string;
  message: string;
}> {
  await assertAdminSession();
  const outletId = getActiveOutletId();
  const cleanSeq = Math.max(0, Math.floor(Number(targetSeq) || 0));
  const businessDateKey = getBusinessDateKey();
  verifiedInvoiceSeedDate = businessDateKey;

  if (redis) {
    try {
      const counterKey = `${getRedisPrefix()}:invoice_sequence:${businessDateKey}`;
      await redis.set(counterKey, cleanSeq.toString());
    } catch (rErr) {
      console.warn('Redis resetInvoiceSequence warning:', rErr);
    }
  }

  if (isMongoConfigured()) {
    try {
      const db = await getMongoDb();
      if (db) {
        await db.collection('counters').updateOne(
          { outletId, name: `invoice_sequence_${businessDateKey}` },
          { $set: { seq: cleanSeq } },
          { upsert: true }
        );
      }
    } catch (mErr) {
      console.warn('MongoDB resetInvoiceSequence warning:', mErr);
    }
  }

  const nextSeq = cleanSeq + 1;
  const nextInvoiceNo = formatInvoiceNumberCore(businessDateKey, nextSeq);
  return {
    success: true,
    nextInvoiceNumber: nextInvoiceNo,
    message: `Invoice sequence successfully reset for ${businessDateKey}. Next invoice will be ${nextInvoiceNo}.`,
  };
}

// ==========================================

const takeawayTokenMutex = new AsyncMutex('takeaway_token_lock');

function formatTakeawayToken(seq: number | string): string {
  const cleanStr = String(seq || '').trim();
  const digits = cleanStr.replace(/\D/g, '');
  const num = parseInt(digits, 10);
  if (!isNaN(num) && num > 0) {
    return String(num).padStart(3, '0');
  }
  return '001';
}

export async function peekNextTakeawayTokenNumber(): Promise<string> {
  try {
    const businessDateKey = getBusinessDateKey();
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const startOfTodayMs = today.getTime();

    const orders = await getOrdersInternal();
    let maxTodayToken = 0;

    for (const o of orders) {
      if (!o) continue;
      const orderTime = Number(o.createdAt) || 0;
      const orderBusinessDate = o.businessDateKey || getBusinessDateKey(orderTime);
      const isToday = orderBusinessDate === businessDateKey || orderTime >= startOfTodayMs;

      if (isToday) {
        const isTk = String(o.orderType || '').toLowerCase().includes('takeaway') ||
          String(o.tableNumber || '').toLowerCase().includes('takeaway');
        if (isTk) {
          if (o.tokenNumber) {
            const num = parseInt(String(o.tokenNumber).replace(/\D/g, ''), 10);
            if (!isNaN(num) && num > maxTodayToken) {
              maxTodayToken = num;
            }
          }
          const match = String(o.tableNumber || '').match(/#?(\d+)/);
          if (match) {
            const num = parseInt(match[1], 10);
            if (!isNaN(num) && num > maxTodayToken) {
              maxTodayToken = num;
            }
          }
        }
      }
    }

    if (isMongoConfigured()) {
      try {
        const db = await getMongoDb();
        if (db) {
          const doc = await db.collection('counters').findOne({
            outletId: getActiveOutletId(),
            name: `takeaway_token_${businessDateKey}`,
          });
          if (doc && typeof doc.seq === 'number' && doc.seq > maxTodayToken) {
            maxTodayToken = doc.seq;
          }
        }
      } catch {
        // ignore
      }
    }

    return formatTakeawayToken(maxTodayToken + 1);
  } catch {
    return '001';
  }
}

let verifiedTakeawaySeedDate = '';

export async function allocateTakeawayToken(customToken?: string): Promise<string> {
  return await takeawayTokenMutex.runExclusive(async () => {
    // If a valid custom token was provided (e.g. from POS cashier explicit input), format and sanitize it
    if (customToken && String(customToken).trim()) {
      return formatTakeawayToken(customToken);
    }

    const businessDateKey = getBusinessDateKey();
    const outletId = getActiveOutletId();

    // For Electron desktop, SQLite is the authoritative operational source of truth
    // and already handles atomic takeaway token allocation. Skip the cold seed + MongoDB/Redis paths
    // to avoid bypassing SQLite's atomic guarantees.
    // Server Actions run in the main Electron process context, so we can use node:sqlite directly.
    const dbPath = getElectronSqliteDbPath();

    if (dbPath && isServerSqliteAvailable(dbPath)) {
      try {
        const result = getNextTakeawayTokenFromSqlite(dbPath);
        if (result) {
          return result;
        }
        console.warn('[Electron] Failed to get next takeaway token from SQLite, falling back to cold seed path');
      } catch (sqliteErr) {
        console.warn('[Electron] Takeaway token allocation warning:', sqliteErr);
      }
    }

    // Define startOfTodayMs for use in cold seed and Redis/Mongo logic
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const startOfTodayMs = today.getTime();

    const needsColdSeed = verifiedTakeawaySeedDate !== businessDateKey;

    let maxTodayToken = 0;
    if (needsColdSeed) {
      // Cold seed: fetch orders from all sources to determine the true max token.
      // Use forceRefresh=true to bypass the 6-second in-memory cache and get
      // the latest data from the primary data source (SQLite for Electron, MongoDB/Redis otherwise).
      const orders = await getOrdersInternal(true, true, true);

      for (const o of orders) {
        if (!o) continue;
        const orderTime = Number(o.createdAt) || 0;
        const orderBusinessDate = o.businessDateKey || getBusinessDateKey(orderTime);
        const isToday = orderBusinessDate === businessDateKey || orderTime >= startOfTodayMs;

        if (isToday) {
          const isTk = String(o.orderType || '').toLowerCase().includes('takeaway') ||
            String(o.tableNumber || '').toLowerCase().includes('takeaway');
          if (isTk) {
            if (o.tokenNumber) {
              const num = parseInt(String(o.tokenNumber).replace(/\D/g, ''), 10);
              if (!isNaN(num) && num > maxTodayToken) {
                maxTodayToken = num;
              }
            }
            const match = String(o.tableNumber || '').match(/#(\d+)/);
            if (match) {
              const num = parseInt(match[1], 10);
              if (!isNaN(num) && num > maxTodayToken) {
                maxTodayToken = num;
              }
            }
          }
        }
      }
    }

    let allocatedSeq = maxTodayToken + 1;

    // Distributed MongoDB atomic increment if configured
    if (isMongoConfigured()) {
      try {
        const db = await getMongoDb();
        if (db) {
          if (needsColdSeed && maxTodayToken > 0) {
            await db.collection('counters').updateOne(
              { outletId, name: `takeaway_token_${businessDateKey}` },
              { $max: { seq: maxTodayToken } },
              { upsert: true }
            );
          }
          const counterDoc = await db.collection('counters').findOneAndUpdate(
            { outletId, name: `takeaway_token_${businessDateKey}` },
            { $inc: { seq: 1 }, $setOnInsert: { createdAt: new Date() } },
            { upsert: true, returnDocument: 'after' }
          );
          verifiedTakeawaySeedDate = businessDateKey;
          const mongoSeq = counterDoc?.value?.seq || (counterDoc as any)?.seq || 1;
          allocatedSeq = Math.max(mongoSeq, allocatedSeq);
        }
      } catch (err) {
        console.warn('MongoDB takeaway token counter fallback:', err);
      }
    }

    // Distributed Redis atomic increment if configured
    if (redis) {
      try {
        const counterKey = `${getRedisPrefix()}:takeaway_token:${businessDateKey}`;
        if (needsColdSeed && maxTodayToken > 0) {
          const current = await redis.get(counterKey);
          if (!current || parseInt(current, 10) < maxTodayToken) {
            await redis.set(counterKey, maxTodayToken.toString());
          }
        }
        verifiedTakeawaySeedDate = businessDateKey;
        const redisSeq = await redis.incr(counterKey);
        allocatedSeq = Math.max(Number(redisSeq) || 1, allocatedSeq);
      } catch {
        // fallback
      }
    }

    return formatTakeawayToken(allocatedSeq);
  });
}

export async function getNextTakeawayTokenNumber(): Promise<string> {
  await assertAdminSession();
  return await peekNextTakeawayTokenNumber();
}

// 2:00 AM NIGHT SHIFT & 7-DAY Z-REPORT SYSTEM
// ==========================================

const dailyReportsKey = () => `${getRedisPrefix()}:daily_reports`;
let cachedReportsStore: { outletId: string; data: DailyReportsStore; timestamp: number } | null = null;
const REPORTS_CACHE_TTL_MS = 30000; // 30-second in-memory cache to prevent repeated MongoDB queries

let dailySummaryMemoryCache: {
  outletId: string;
  dateKey: string;
  data: any;
  timestamp: number;
} | null = null;
const DAILY_SUMMARY_CACHE_TTL_MS = 20000; // 20-second in-memory cache for instant dashboard polling

async function getDailyReportsStoreInternal(): Promise<DailyReportsStore> {
  const outletId = getActiveOutletId();

  if (cachedReportsStore && cachedReportsStore.outletId === outletId && (Date.now() - cachedReportsStore.timestamp < REPORTS_CACHE_TTL_MS)) {
    return cachedReportsStore.data;
  }

  const electronDbPath = getElectronSqliteDbPath();
  if (electronDbPath && isServerSqliteAvailable(electronDbPath)) {
    try {
      const reports = getSqliteHistoricalZReports(electronDbPath, 365);
      const lastResetDate = getSqliteLastResetDate(electronDbPath) || getBusinessDateKey();
      const store: DailyReportsStore = {
        lastResetBusinessDate: lastResetDate,
        reports: reports.map((r) => ({
          dateKey: r.dateKey,
          formattedDate: r.formattedDate || formatBusinessDateKey(r.dateKey),
          closedAt: r.closedAt,
          isAutoClosed: r.isAutoClosed,
          totalOrders: r.totalOrders,
          dineInOrders: r.dineInOrders,
          takeawayOrders: r.takeawayOrders,
          completedOrders: r.completedOrders,
          cancelledOrders: r.cancelledOrders,
          totalRevenue: r.totalRevenue,
          cashRevenue: r.cashRevenue,
          upiRevenue: r.upiRevenue,
          cardRevenue: r.cardRevenue,
          totalDiscount: r.totalDiscount,
          totalTax: r.totalTax,
          itemsSold: r.itemsSold || [],
          cashDrawer: r.cashDrawer,
        })),
      };
      cachedReportsStore = { outletId, data: store, timestamp: Date.now() };
      return store;
    } catch (err) {
      console.warn('[SQLite] getDailyReportsStore error:', (err as Error)?.message);
    }
  }

  if (isMongoConfigured()) {
    try {
      const mongoStore = await getMongoDailyReportsStore(outletId);
      if (mongoStore !== null) {
        cachedReportsStore = { outletId, data: mongoStore, timestamp: Date.now() };
        return mongoStore;
      }
    } catch (err) {
      console.warn('[MongoDB] getDailyReportsStore error:', (err as Error)?.message);
    }
  }

  if (redis) {
    try {
      const raw = await redis.get(dailyReportsKey());
      if (raw) {
        const parsed = JSON.parse(raw);
        cachedReportsStore = { outletId, data: parsed, timestamp: Date.now() };
        return parsed;
      }
    } catch (err) {
      console.error('Redis error reading daily reports:', err);
    }
  }

  // No operational reads from daily_reports.json (JSON files are append-only logs)
  const defaultStore: DailyReportsStore = {
    lastResetBusinessDate: getBusinessDateKey(),
    reports: [],
  };
  cachedReportsStore = { outletId, data: defaultStore, timestamp: Date.now() };
  return defaultStore;
}

export async function getDailyReportsStore(): Promise<DailyReportsStore> {
  await assertAdminSession();
  return getDailyReportsStoreInternal();
}

async function saveDailyReportsStore(store: DailyReportsStore): Promise<void> {
  const outletId = getActiveOutletId();
  const electronDbPath = getElectronSqliteDbPath();
  if (electronDbPath && isServerSqliteAvailable(electronDbPath)) {
    try {
      for (const r of store.reports || []) {
        saveSqliteDailySalesReport(electronDbPath, r);
      }
      if (store.lastResetBusinessDate) {
        setSqliteLastResetDate(electronDbPath, store.lastResetBusinessDate);
      }
    } catch (err) {
      console.warn('[SQLite] saveDailyReportsStore error:', (err as Error)?.message);
    }
  }
  if (isMongoConfigured()) {
    await saveMongoDailyReportsStore(outletId, store);
  }
  cachedReportsStore = { outletId, data: store, timestamp: Date.now() };
  dailySummaryMemoryCache = null;

  if (redis) {
    try {
      await redis.set(dailyReportsKey(), JSON.stringify(store));
    } catch (err) {
      console.error('Redis error in saveDailyReportsStore:', err);
      if (!isMongoConfigured()) throw err;
    }
  }
  // JSON files are strictly append-only audit logs — never written as operational stores
  appendDataLog('daily_reports_save', { count: store.reports?.length || 0, lastResetBusinessDate: store.lastResetBusinessDate });
}

/**
 * Checks if the current local time has crossed 02:00 AM into a new business day.
 * If yes, archives yesterday's Z-Report, resets the operational dashboard,
 * triggers the 1-Year Retention & 85% Auto-Pruner, and archives past shift orders.
 */
let lastShiftCheckTimeMs = 0;

async function checkAndAutoResetShiftCore(): Promise<boolean> {
  const now = Date.now();
  // Throttle shift check to at most once every 30 seconds to prevent concurrent parallel lock contention
  if (now - lastShiftCheckTimeMs < 30000) {
    return false;
  }
  lastShiftCheckTimeMs = now;
  const currentBusinessDate = getBusinessDateKey();
  const store = await getDailyReportsStoreInternal();

  if (store.lastResetBusinessDate !== currentBusinessDate) {
    const previousDateKey = store.lastResetBusinessDate;
    
    // Cross-reference both active and archived historical orders to compute the full shift report
    const [allActive, allHistory] = await Promise.all([
      getOrdersInternal(true, false),
      getArchivedOrdersInternal(2000),
    ]);
    const orderMap = new Map<string, any>();
    allActive.forEach((o) => { if (o?.id) orderMap.set(o.id, o); });
    allHistory.forEach((o) => { if (o?.id && !orderMap.has(o.id)) orderMap.set(o.id, o); });
    const allOrders = Array.from(orderMap.values());

    const shiftOrders = allOrders.filter((o) => {
      if (!o) return false;
      const orderDate = o.businessDateKey || (o.createdAt ? getBusinessDateKey(o.createdAt) : null);
      return orderDate === previousDateKey;
    });

    const previousZReport = computeZReportFromOrders(shiftOrders, previousDateKey, true);

    // Safeguard: Never overwrite an existing valid report with a zero-order dummy report
    const existingReport = store.reports.find(r => r.dateKey === previousDateKey);
    if (previousZReport.totalOrders === 0 && existingReport && (existingReport.totalOrders > 0 || existingReport.totalRevenue > 0)) {
      // Keep existing valid report
    } else {
      store.reports = store.reports.filter(r => r.dateKey !== previousDateKey);
      store.reports.unshift(previousZReport);
    }

    // Maintain a full 365-day history of daily rollups for annual analytics
    if (store.reports.length > 365) {
      store.reports = store.reports.slice(0, 365);
    }
    store.lastResetBusinessDate = currentBusinessDate;
    await saveDailyReportsStore(store);

    // Auto-clean at 2:00 AM: archive completed/cancelled orders from previous shifts.
    // ALWAYS preserve all unsettled active orders (New, Preparing, Ready, Served tables that haven't paid yet)
    // AND all orders placed in the new/current business day!
    const freshOrders = allActive.filter((o: any) => {
      const s = String(o.status || '').toLowerCase().trim();
      const isUnsettledTable = !o.isSettled && s !== 'cancelled' && s !== 'canceled' && s !== 'completed';
      if (isUnsettledTable) return true;
      return getBusinessDateKey(o.createdAt) === currentBusinessDate;
    });

    if (freshOrders.length !== allActive.length) {
      const archived = allActive.filter((o: any) => !freshOrders.includes(o));
      if (archived.length > 0) {
        await appendToOrdersHistory(archived);
      }
      await saveOrders(freshOrders);
    }

    // Trigger the MongoDB 1-Year Retention Guarantee & 85% Storage Auto-Pruning Engine
    if (isMongoConfigured()) {
      try {
        await runMongoRetentionCheck(getActiveOutletId());
      } catch (err) {
        console.error('[MongoDB Retention] Auto-prune error during shift rollover:', err);
      }
    }

    try {
      revalidatePath('/admin');
      revalidatePath('/admin/orders');
    } catch {
      // Ignore during Server Component render phase (Next.js App Router design)
    }
    return true;
  }
  return false;
}

/**
 * Manual Admin Shift Reset (End-of-Day Close):
 * Allows the manager to manually close the night shift at any time.
 * Archives current totals into daily reports and clears completed orders from active view,
 * while strictly PRESERVING all active dining tables that haven't paid yet!
 */

/**
 * Secure Backend Cron Shift Reset:
 * Automated daily reset triggered by the backend cron job.
 * - Computes and finalizes the Z-Report for the concluding shift.
 * - Saves report to MongoDB daily_sales_reports and daily_reports.json.
 * - Archives completed/settled orders to permanent history (orders_history).
 * - NEVER DELETES ANY PAST ORDERS FROM THE DATABASE.
 * - Resets daily counters (takeaway tokens start fresh for the new day).
 * - Revalidates all admin and POS cache paths.
 */
export async function executeDailyShiftResetCron(options?: {
  targetDateKey?: string;
  force?: boolean;
  authorizationProof?: string;
}): Promise<{
  success: boolean;
  message: string;
  shiftClosed: string;
  newBusinessDate: string;
  report: DailyReportSummary;
  ordersArchivedCount: number;
  timestamp: number;
}> {
  const proof = String(options?.authorizationProof || '');
  const isServerSecret =
    Boolean(process.env.CRON_SECRET && proof === process.env.CRON_SECRET)
    || Boolean(process.env.ADMIN_PASSWORD && proof === process.env.ADMIN_PASSWORD);
  const isAdminProof = await verifySessionToken(proof);
  if (!isServerSecret && !isAdminProof) {
    throw new Error('Unauthorized: Daily shift reset requires verified authorization');
  }
  return await ordersLock.runExclusive(async () => {
    const currentBusinessDate = getBusinessDateKey();
    const store = await getDailyReportsStoreInternal();
    const targetShift = options?.targetDateKey || store.lastResetBusinessDate || currentBusinessDate;

    // Fetch all orders across active and history for the shift
    const allActive = await getOrdersInternal(true, false);
    const allHistory = await getArchivedOrdersInternal(5000);
    const orderMap = new Map<string, any>();
    allActive.forEach((o) => { if (o?.id) orderMap.set(o.id, o); });
    allHistory.forEach((o) => { if (o?.id && !orderMap.has(o.id)) orderMap.set(o.id, o); });
    const allOrders = Array.from(orderMap.values());

    const shiftOrders = allOrders.filter((o) => {
      if (!o) return false;
      const orderDate = o.businessDateKey || getBusinessDateKey(o.createdAt || Date.now());
      return orderDate === targetShift;
    });

    const report = computeZReportFromOrders(shiftOrders, targetShift, true);

    // Update Daily Reports Store
    store.reports = store.reports.filter((r) => r.dateKey !== targetShift);
    store.reports.unshift(report);
    if (store.reports.length > 365) {
      store.reports = store.reports.slice(0, 365);
    }
    store.lastResetBusinessDate = currentBusinessDate;
    await saveDailyReportsStore(store);

    // Archive all settled/completed/cancelled orders to history (never deleting them from DB)
    const completedOrSettled = shiftOrders.filter((o) => {
      const s = String(o.status || '').toLowerCase().trim();
      return Boolean(o.isSettled) || s === 'completed' || s === 'cancelled' || s === 'canceled';
    });
    if (completedOrSettled.length > 0) {
      await appendToOrdersHistory(completedOrSettled);
    }

    // Keep only genuinely unsettled active dining tables for the new shift and prune active orders storage
    const archivedIds = new Set(completedOrSettled.map((o) => String(o.id)));
    const remainingActive = allActive.filter((o) => !archivedIds.has(String(o.id)));
    await saveOrders(remainingActive);

    // Invalidate Next.js cache paths
    try {
      revalidatePath('/admin');
      revalidatePath('/admin/orders');
      revalidatePath('/admin/pos');
    } catch { }

    const timestamp = Date.now();
    return {
      success: true,
      message: `Shift ${targetShift} successfully closed and archived. Next active live shift: ${currentBusinessDate}.`,
      shiftClosed: targetShift,
      newBusinessDate: currentBusinessDate,
      report,
      ordersArchivedCount: completedOrSettled.length,
      timestamp,
    };
  });
}

export async function resetDailyShift(reconciliation?: {
  openingFloat?: number;
  cashExpenses?: number;
  actualCash?: number;
  notes?: string;
}): Promise<{ success: boolean; report: DailyReportSummary }> {
  await assertAdminSession();
  const currentBusinessDate = getBusinessDateKey();
  const orders = await getOrders(true);
  const report = computeZReportFromOrders(orders, currentBusinessDate, false);

  if (reconciliation) {
    const openingFloat = Math.max(0, Number(reconciliation.openingFloat) || 0);
    const cashExpenses = Math.max(0, Number(reconciliation.cashExpenses) || 0);
    const cashSales = Math.max(0, Number(report.cashRevenue) || 0);
    const expectedCash = Math.round((openingFloat + cashSales - cashExpenses) * 100) / 100;
    const actualCash = typeof reconciliation.actualCash === 'number' && Number.isFinite(reconciliation.actualCash)
      ? Math.max(0, Math.round(reconciliation.actualCash * 100) / 100)
      : expectedCash;
    const variance = Math.round((actualCash - expectedCash) * 100) / 100;

    report.cashDrawer = {
      openingFloat,
      cashSales,
      cashExpenses,
      expectedCash,
      actualCash,
      variance,
      notes: reconciliation.notes ? String(reconciliation.notes).slice(0, 500) : undefined,
    };
  }

  const store = await getDailyReportsStore();
  store.reports = store.reports.filter(r => r.dateKey !== currentBusinessDate);
  store.reports.unshift(report);
  store.lastResetBusinessDate = currentBusinessDate;
  await saveDailyReportsStore(store);

  // Archive settled, completed, and cancelled orders to permanent history so active dashboard starts fresh,
  // while PRESERVING all active tables currently dining (!isSettled).
  const remainingActiveOrders = orders.filter((o: any) => {
    const s = String(o.status || '').toLowerCase().trim();
    return !o.isSettled && s !== 'cancelled' && s !== 'canceled' && s !== 'completed';
  });
  const completedOrCancelled = orders.filter((o: any) => {
    const s = String(o.status || '').toLowerCase().trim();
    return Boolean(o.isSettled) || s === 'completed' || s === 'cancelled' || s === 'canceled';
  });
  if (completedOrCancelled.length > 0) {
    await appendToOrdersHistory(completedOrCancelled);
  }
  await saveOrders(remainingActiveOrders);

  revalidatePath('/admin');
  revalidatePath('/admin/orders');
  revalidatePath('/admin/reports');
  revalidatePath('/admin/pos');
  return { success: true, report };
}

/**
 * Parameters for querying historical Z-Reports.
 */
export interface GetZReportsOptions {
  days?: number;
  range?: '7days' | '30days' | '90days' | '180days' | '6months' | '365days' | '1year' | 'all';
  forceRefresh?: boolean;
}

/**
 * Retrieves Z-Reports for any historical period (e.g., 7 days, 30 days, 6 months, 1 year, or all data).
 * Cross-references both active live orders and historical order archives to guarantee 100% data accuracy.
 * Strictly requires verified admin session.
 */
export async function getHistoricalZReports(options?: GetZReportsOptions): Promise<DailyReportSummary[]> {
  await assertAdminSession();
  if (options?.forceRefresh) {
    await checkAndAutoResetShiftCore();
  } else {
    await maybeCheckAutoResetShift();
  }

  let days = 7;
  const range = options?.range;
  if (range === '6months' || range === '180days') {
    days = 180;
  } else if (range === '30days') {
    days = 30;
  } else if (range === '90days') {
    days = 90;
  } else if (range === 'all' || range === '365days' || range === '1year') {
    days = 365;
  } else if (typeof options?.days === 'number' && options.days > 0) {
    days = options.days;
  }

  if (options?.forceRefresh) {
    cachedReportsStore = null;
    ordersMemoryCache = null;
  }

  // For Electron desktop, SQLite is the authoritative operational source of truth
  // Use it as primary source when MongoDB is unavailable (offline mode)
  const dbPath = getElectronSqliteDbPath();
  if (dbPath && isServerSqliteAvailable(dbPath)) {
    try {
      return await getHistoricalZReportsFromSqliteInternal(dbPath, days);
    } catch (err) {
      console.warn('[SQLite] getHistoricalZReports fallback to MongoDB/local:', (err as Error)?.message);
    }
  }

  const store = await getDailyReportsStoreInternal();
  const currentBusinessDate = getBusinessDateKey();
  // Use today-filtered orders cache so Z-report queries never evict live ordersMemoryCache
  const todayOrders = await getOrdersInternal(true, true);

  const archivedToday = store.reports.find(r => r.dateKey === currentBusinessDate);
  const liveShiftReport = computeZReportFromOrders(todayOrders, currentBusinessDate, false);

  const todayReport: DailyReportSummary = archivedToday
    ? mergeReportSummaries(archivedToday, liveShiftReport)
    : liveShiftReport;

  const reportMap = new Map<string, DailyReportSummary>();
  store.reports.forEach(r => reportMap.set(r.dateKey, r));
  reportMap.set(currentBusinessDate, todayReport);

  // High-performance query optimization: query raw historical archives from MongoDB only when forceRefresh is requested,
  // or if pre-aggregated daily reports store is empty, or if any historical report within the range has 0 orders
  const hasIncompleteReports = store.reports.some(r => r.totalOrders === 0 && r.dateKey !== currentBusinessDate);
  if (options?.forceRefresh || store.reports.length === 0 || hasIncompleteReports) {
    const archiveLimit = range === 'all' || days > 90 ? 2000 : days > 30 ? 600 : 300;
    const [allActiveOrders, archivedOrders] = await Promise.all([
      getOrdersInternal(true, false),
      getArchivedOrdersInternal(archiveLimit),
    ]);

    // Build unified map of unique orders
    const allOrdersMap = new Map<string, any>();
    allActiveOrders.forEach((o) => { if (o?.id) allOrdersMap.set(o.id, o); });
    archivedOrders.forEach((o) => { if (o?.id && !allOrdersMap.has(o.id)) allOrdersMap.set(o.id, o); });
    const allOrders = Array.from(allOrdersMap.values());

    // Group all orders by business date to backfill / verify historical days
    const ordersByDate = new Map<string, any[]>();
    allOrders.forEach(o => {
      if (!o) return;
      const dateKey = o.businessDateKey || (o.createdAt ? getBusinessDateKey(o.createdAt) : null);
      if (dateKey) {
        const list = ordersByDate.get(dateKey) || [];
        list.push(o);
        ordersByDate.set(dateKey, list);
      }
    });

    // Verify or backfill any day where orders exist
    ordersByDate.forEach((dateOrders, dateKey) => {
      if (dateKey === currentBusinessDate) return;
      const existing = reportMap.get(dateKey);
      if (!existing || (existing.totalOrders === 0 && dateOrders.length > 0) || options?.forceRefresh) {
        const recomputed = computeZReportFromOrders(dateOrders, dateKey, true);
        reportMap.set(dateKey, recomputed);
      }
    });
  }

  // Filter out dummy/empty days that have 0 orders and 0 revenue, while ALWAYS preserving today's active shift!
  const meaningfulReports = Array.from(reportMap.values())
    .filter(r => (Number(r.totalOrders) > 0 || Number(r.totalRevenue) > 0 || r.dateKey === currentBusinessDate))
    .sort((a, b) => b.dateKey.localeCompare(a.dateKey));

  if (range === 'all') {
    return meaningfulReports;
  }
  return meaningfulReports.slice(0, days);
}

/**
 * Retrieves Z-Reports for the last 7 business days (backward compatible).
 */
export async function get7DayZReports(): Promise<DailyReportSummary[]> {
  return await getHistoricalZReports({ days: 7 });
}

/**
 * Helper function to get SQLite database path for Electron desktop.
 * Returns empty string if not in Electron desktop environment.
 */
function getElectronSqliteDbPath(): string {
  // Never use local SQLite on serverless cloud deployments (Vercel / AWS Lambda)
  if (process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME) {
    return '';
  }
  if (isElectronDesktop()) {
    return resolveSqliteDbPath();
  }
  // When running standalone `next dev` / `next start` on the POS machine alongside Electron,
  // if the local SQLite database exists on disk and MongoDB is not configured,
  // use the exact same flowpos.sqlite3 file as the single source of truth so server actions
  // (Dashboard, Reports, Summary, Kitchen, Orders, Invoices) never split-brain with the Electron client.
  if (!isMongoConfigured()) {
    const localPath = resolveSqliteDbPath();
    if (localPath && fsSync.existsSync(localPath)) {
      return localPath;
    }
  }
  return '';
}

/**
 * Internal helper to get historical Z-reports from SQLite with desktop-aware filtering.
 * Used by getHistoricalZReports when SQLite is the primary source.
 */
function getHistoricalZReportsFromSqliteInternal(
  dbPath: string,
  limit: number
): DailyReportSummary[] {
  const outletId = getActiveOutletId();
  const reports = getSqliteHistoricalZReports(dbPath, limit);

  // Transform and filter reports
  const transformedReports = reports.map((r: any) => ({
    dateKey: r.dateKey,
    formattedDate: r.formattedDate || formatBusinessDateKey(r.dateKey),
    totalRevenue: Number(r.totalRevenue) || 0,
    cashRevenue: Number(r.cashRevenue) || 0,
    upiRevenue: Number(r.upiRevenue) || 0,
    cardRevenue: Number(r.cardRevenue) || 0,
    totalOrders: Number(r.totalOrders) || 0,
    dineInOrders: Number(r.dineInOrders) || 0,
    takeawayOrders: Number(r.takeawayOrders) || 0,
    completedOrders: Number(r.completedOrders) || 0,
    cancelledOrders: Number(r.cancelledOrders) || 0,
    totalDiscount: Number(r.totalDiscount) || 0,
    totalTax: Number(r.totalTax) || 0,
    itemsSold: Array.isArray(r.itemsSold) ? r.itemsSold : [],
    closedAt: r.closedAt || 0,
    isAutoClosed: Boolean(r.isAutoClosed),
  }));

  // Preserve today's active shift by computing live orders from SQLite
  const currentBusinessDate = getBusinessDateKey();
  const todayOrders = getSqliteActiveOrders(dbPath, 500, true);
  const liveShiftReport = computeZReportFromOrders(todayOrders, currentBusinessDate, false);

  // Merge with today's report
  const archivedToday = transformedReports.find(r => r.dateKey === currentBusinessDate);
  const todayReport: DailyReportSummary = archivedToday
    ? mergeReportSummaries(archivedToday, liveShiftReport)
    : liveShiftReport;

  // Insert today's report at the beginning
  const reportMap = new Map<string, DailyReportSummary>();
  transformedReports.forEach(r => reportMap.set(r.dateKey, r));
  if (todayReport.dateKey) {
    reportMap.set(currentBusinessDate, todayReport);
  }

  // Convert to array and filter
  const result = Array.from(reportMap.values())
    .filter(r => Number(r.totalOrders) > 0 || Number(r.totalRevenue) > 0 || r.dateKey === currentBusinessDate)
    .sort((a, b) => b.dateKey.localeCompare(a.dateKey));

  return result.slice(0, limit);
}

/**
 * Re-indexes, synchronizes, and guarantees data integrity for all daily Z-Reports
 * across active orders and permanent historical archives.
 */
export async function syncAndVerifyAllReportsAction(): Promise<{
  success: boolean;
  count: number;
  message: string;
}> {
  await assertAdminSession();
  const currentKey = getBusinessDateKey();
  const reports = await getHistoricalZReports({ range: 'all', forceRefresh: true });
  const meaningfulReports = reports.filter(r => r.totalOrders > 0 || r.dateKey === currentKey);
  const store = await getDailyReportsStoreInternal();
  store.reports = meaningfulReports;
  store.lastResetBusinessDate = currentKey;
  await saveDailyReportsStore(store);

  try {
    revalidatePath('/admin');
    revalidatePath('/admin/orders');
    revalidatePath('/admin/pos');
  } catch { }

  return {
    success: true,
    count: reports.length,
    message: `Successfully verified and synchronized ${reports.length} daily Z-reports across operational database and audit history.`,
  };
}

export async function getDailySalesSummary(targetDateKey?: string): Promise<any> {
  await assertAdminSession();
  const outletId = getActiveOutletId();
  const dateKey = targetDateKey || getBusinessDateKey();

  const electronDbPath = getElectronSqliteDbPath();
  const isElectronSqlite = Boolean(electronDbPath && isServerSqliteAvailable(electronDbPath));

  if (
    !isElectronSqlite &&
    dailySummaryMemoryCache &&
    dailySummaryMemoryCache.outletId === outletId &&
    dailySummaryMemoryCache.dateKey === dateKey &&
    Date.now() - dailySummaryMemoryCache.timestamp < DAILY_SUMMARY_CACHE_TTL_MS
  ) {
    return dailySummaryMemoryCache.data;
  }

  if (isElectronSqlite && electronDbPath) {
    const todaySales = getSqliteDailySales(electronDbPath, dateKey);
    const yesterdayKey = getBusinessDateKey(Date.now() - 24 * 60 * 60 * 1000);
    const yesterdaySales = getSqliteDailySales(electronDbPath, yesterdayKey);
    const result = {
      date: formatBusinessDateKey(dateKey),
      dateKey,
      totalOrders: todaySales.totalOrders,
      dineInOrders: todaySales.dineInOrders,
      takeawayOrders: todaySales.takeawayOrders,
      completedOrders: todaySales.completedOrders,
      cancelledOrders: todaySales.cancelledOrders,
      totalRevenue: todaySales.totalRevenue,
      cashRevenue: todaySales.cashRevenue,
      upiRevenue: todaySales.upiRevenue,
      cardRevenue: todaySales.cardRevenue,
      totalDiscount: todaySales.totalDiscount,
      totalTax: todaySales.totalTax,
      yesterdayRevenue: yesterdaySales.totalRevenue,
      yesterdayOrders: yesterdaySales.totalOrders,
      topSellingItems: (todaySales.itemsSold || []).slice(0, 10).map((it: any) => ({
        name: it.name,
        quantity: it.quantity,
        amount: it.totalAmount,
      })),
    };
    dailySummaryMemoryCache = { outletId, dateKey, data: result, timestamp: Date.now() };
    return result;
  }

  await checkAndAutoResetShiftCore();
  const currentBusinessDate = getBusinessDateKey();
  const [orders, store] = await Promise.all([
    dateKey === currentBusinessDate
      ? getOrdersInternal(true, true)
      : isMongoConfigured()
        ? getMongoOrdersByDateFilter(outletId, { dateRange: 'custom', startDate: dateKey, endDate: dateKey })
        : getOrdersInternal(true, false),
    getDailyReportsStoreInternal(),
  ]);
  const archivedToday = store.reports.find(r => r.dateKey === dateKey);
  const liveShiftReport = computeZReportFromOrders(orders, dateKey);

  const report: DailyReportSummary = archivedToday
    ? mergeReportSummaries(archivedToday, liveShiftReport)
    : liveShiftReport;

  // Find yesterday's report for accurate vs yesterday comparison
  const yesterdayKey = getBusinessDateKey(Date.now() - 24 * 60 * 60 * 1000);
  const yesterdayReport =
    store.reports.find(r => r.dateKey === yesterdayKey) ||
    store.reports.find(r => r.dateKey && r.dateKey !== dateKey);
  const yesterdayRevenue = yesterdayReport?.totalRevenue || 0;
  const yesterdayOrders = yesterdayReport?.totalOrders || 0;

  const result = {
    date: report.formattedDate,
    dateKey: report.dateKey,
    totalOrders: report.totalOrders,
    dineInOrders: report.dineInOrders,
    takeawayOrders: report.takeawayOrders,
    completedOrders: report.completedOrders,
    cancelledOrders: report.cancelledOrders,
    totalRevenue: report.totalRevenue,
    cashRevenue: report.cashRevenue,
    upiRevenue: report.upiRevenue,
    cardRevenue: report.cardRevenue,
    totalDiscount: report.totalDiscount,
    totalTax: report.totalTax,
    yesterdayRevenue,
    yesterdayOrders,
    topSellingItems: (report.itemsSold || []).slice(0, 10).map((it: any) => ({
      name: it.name,
      quantity: it.quantity,
      amount: it.totalAmount,
    })),
  };

  dailySummaryMemoryCache = {
    outletId,
    dateKey,
    data: result,
    timestamp: Date.now(),
  };

  return result;
}

/**
 * Get daily sales summary from SQLite (for desktop POS when MongoDB is unavailable).
 * Queries the invoices table directly for the given date key.
 */
export async function getDailySalesSummaryFromSqlite(targetDateKey?: string): Promise<any> {
  await assertAdminSession();
  const outletId = getActiveOutletId();
  const dateKey = targetDateKey || getBusinessDateKey();

  if (
    dailySummaryMemoryCache &&
    dailySummaryMemoryCache.outletId === outletId &&
    dailySummaryMemoryCache.dateKey === dateKey &&
    Date.now() - dailySummaryMemoryCache.timestamp < DAILY_SUMMARY_CACHE_TTL_MS
  ) {
    return dailySummaryMemoryCache.data;
  }

  await checkAndAutoResetShiftCore();
  const currentBusinessDate = getBusinessDateKey();

  let store: DailyReportsStore;

  const dbPath = resolveSqliteDbPath();
  if (isServerSqliteAvailable(dbPath)) {
    try {
      store = await getSqliteDailySalesFromStore(dateKey);
    } catch (err) {
      console.warn('[SQLite] getDailySalesSummaryFromSqlite fallback to MongoDB/local:', (err as Error)?.message);
      store = await getDailyReportsStoreInternal();
    }
  } else {
    store = await getDailyReportsStoreInternal();
  }

  const archivedToday = store.reports.find(r => r.dateKey === dateKey);
  const liveShiftReport = computeZReportFromOrders([], dateKey);

  const report: DailyReportSummary = archivedToday
    ? mergeReportSummaries(archivedToday, liveShiftReport)
    : liveShiftReport;

  const result = {
    date: report.formattedDate,
    dateKey: report.dateKey,
    totalOrders: report.totalOrders,
    dineInOrders: report.dineInOrders,
    takeawayOrders: report.takeawayOrders,
    completedOrders: report.completedOrders,
    cancelledOrders: report.cancelledOrders,
    totalRevenue: report.totalRevenue,
    cashRevenue: report.cashRevenue,
    upiRevenue: report.upiRevenue,
    cardRevenue: report.cardRevenue,
    totalDiscount: report.totalDiscount,
    totalTax: report.totalTax,
    yesterdayRevenue: 0,
    yesterdayOrders: 0,
    topSellingItems: (report.itemsSold || []).slice(0, 10).map((it: any) => ({
      name: it.name,
      quantity: it.quantity,
      amount: it.totalAmount,
    })),
  };

  dailySummaryMemoryCache = {
    outletId,
    dateKey,
    data: result,
    timestamp: Date.now(),
  };

  return result;
}

/**
 * Get historical Z-reports from SQLite (for desktop POS when MongoDB is unavailable).
 */
export async function getHistoricalZReportsFromSqlite(limit = 30): Promise<any[]> {
  await assertAdminSession();
  const outletId = getActiveOutletId();

  const dbPath = resolveSqliteDbPath();
  if (isServerSqliteAvailable(dbPath)) {
    try {
      return await getSqliteHistoricalZReportsFromFile(dbPath, limit);
    } catch (err) {
      console.warn('[SQLite] getHistoricalZReportsFromSqlite fallback to MongoDB:', (err as Error)?.message);
      const mongoStore = await getMongoDailyReportsStore(outletId);
      if (mongoStore && mongoStore.reports) {
        return mongoStore.reports.slice(0, limit).map((r: any) => ({
          dateKey: r.dateKey,
          formattedDate: r.formattedDate,
          totalRevenue: Number(r.totalRevenue) || 0,
          cashRevenue: Number(r.cashRevenue) || 0,
          upiRevenue: Number(r.upiRevenue) || 0,
          cardRevenue: Number(r.cardRevenue) || 0,
          totalOrders: Number(r.totalOrders) || 0,
          dineInOrders: Number(r.dineInOrders) || 0,
          takeawayOrders: Number(r.takeawayOrders) || 0,
          completedOrders: Number(r.completedOrders) || 0,
          cancelledOrders: Number(r.cancelledOrders) || 0,
          totalDiscount: Number(r.totalDiscount) || 0,
          totalTax: Number(r.totalTax) || 0,
          itemsSold: r.itemsSold || [],
          closedAt: r.closedAt || 0,
          isAutoClosed: Boolean(r.isAutoClosed),
        }));
      }
      return [];
    }
  }

  const mongoStore = await getMongoDailyReportsStore(outletId);
  if (mongoStore && mongoStore.reports) {
    return mongoStore.reports.slice(0, limit).map((r: any) => ({
      dateKey: r.dateKey,
      formattedDate: r.formattedDate,
      totalRevenue: Number(r.totalRevenue) || 0,
      cashRevenue: Number(r.cashRevenue) || 0,
      upiRevenue: Number(r.upiRevenue) || 0,
      cardRevenue: Number(r.cardRevenue) || 0,
      totalOrders: Number(r.totalOrders) || 0,
      dineInOrders: Number(r.dineInOrders) || 0,
      takeawayOrders: Number(r.takeawayOrders) || 0,
      completedOrders: Number(r.completedOrders) || 0,
      cancelledOrders: Number(r.cancelledOrders) || 0,
      totalDiscount: Number(r.totalDiscount) || 0,
      totalTax: Number(r.totalTax) || 0,
      itemsSold: r.itemsSold || [],
      closedAt: r.closedAt || 0,
      isAutoClosed: Boolean(r.isAutoClosed),
    }));
  }
  return [];
}

/**
 * Get orders by date from SQLite (for desktop POS when MongoDB is unavailable).
 */
export async function getOrdersByDateFromSqlite(dateKey: string, limit = 500): Promise<any[]> {
  await assertAdminSession();
  const outletId = getActiveOutletId();

  const dbPath = resolveSqliteDbPath();
  if (isServerSqliteAvailable(dbPath)) {
    try {
      return await getSqliteOrdersByDate(dbPath, dateKey, limit);
    } catch (err) {
      console.warn('[SQLite] getOrdersByDateFromSqlite fallback to local:', (err as Error)?.message);
    }
  }

  // Fallback to getOrdersInternal which uses file-based or MongoDB
  return await getOrdersInternal(true, true);
}

async function getSqliteDailySalesFromStore(dateKey: string): Promise<DailyReportsStore> {
  const dbPath = resolveSqliteDbPath();
  if (!dbPath) throw new Error('SQLite DB path not configured');

  const sales = await getSqliteDailySales(dbPath, dateKey);

  // Build a minimal DailyReportsStore from the sales data
  const reports: DailyReportSummary[] = [{
    dateKey,
    formattedDate: formatBusinessDateKey(dateKey),
    closedAt: Date.now(),
    isAutoClosed: false,
    totalOrders: sales.totalOrders,
    dineInOrders: sales.dineInOrders,
    takeawayOrders: sales.takeawayOrders,
    completedOrders: sales.completedOrders,
    cancelledOrders: sales.cancelledOrders,
    totalRevenue: sales.totalRevenue,
    cashRevenue: sales.cashRevenue,
    upiRevenue: sales.upiRevenue,
    cardRevenue: sales.cardRevenue,
    totalDiscount: sales.totalDiscount || 0,
    totalTax: sales.totalTax || 0,
    itemsSold: sales.itemsSold || [],
  }];

  return {
    lastResetBusinessDate: dateKey,
    reports,
  };
}

async function getSqliteHistoricalZReportsFromFile(filePath: string, limit: number): Promise<any[]> {
  const reports = await getSqliteHistoricalZReports(filePath, limit);

  return reports.map((r: any) => ({
    dateKey: r.dateKey,
    formattedDate: r.formattedDate,
    totalRevenue: Number(r.totalRevenue) || 0,
    cashRevenue: Number(r.cashRevenue) || 0,
    upiRevenue: Number(r.upiRevenue) || 0,
    cardRevenue: Number(r.cardRevenue) || 0,
    totalOrders: Number(r.totalOrders) || 0,
    dineInOrders: Number(r.dineInOrders) || 0,
    takeawayOrders: Number(r.takeawayOrders) || 0,
    completedOrders: Number(r.completedOrders) || 0,
    cancelledOrders: Number(r.cancelledOrders) || 0,
    totalDiscount: Number(r.totalDiscount) || 0,
    totalTax: Number(r.totalTax) || 0,
    itemsSold: r.itemsSold || [],
    closedAt: r.closedAt || 0,
    isAutoClosed: Boolean(r.isAutoClosed),
  }));
}

export async function getInstalledWindowsPrinters(): Promise<string[]> {
  await assertAdminSession();
  if (process.platform !== 'win32') return [];
  try {
    const { stdout } = await execPromise(
      'powershell -NoProfile -Command "Get-Printer | Select-Object -ExpandProperty Name"'
    );
    return stdout
      .split('\n')
      .map(p => p.trim())
      .filter(p => Boolean(p));
  } catch (e) {
    console.error('Error fetching Windows printers:', e);
    return [];
  }
}

const windowsPrinterLock = new AsyncMutex();

export async function printSilentViaWindows(
  textContent: string,
  printerName?: string
): Promise<{ success: boolean; message?: string }> {
  await assertAdminSession();
  if (process.platform !== 'win32') {
    return { success: false, message: 'Direct Windows spooler is only supported on Windows.' };
  }

  // Security: strict regex validation on printerName to prevent PowerShell injection
  const cleanPrinter = printerName ? printerName.trim() : '';
  if (cleanPrinter && !/^[a-zA-Z0-9_\-\s.()]+$/.test(cleanPrinter)) {
    return { success: false, message: 'Invalid printer name characters.' };
  }

  return await windowsPrinterLock.runExclusive(async () => {
    let tempFile: string | null = null;
    try {
      tempFile = path.join(os.tmpdir(), `receipt_${Date.now()}_${crypto.randomBytes(3).toString('hex')}.txt`);
      // Add clean line feeds for manual tear-off / cutter margin.
      // Avoid raw binary ESC/POS control bytes in plain .txt files as PowerShell Out-Printer
      // renders them as visible ASCII glyphs (^]V^A or ←d♥↔V☺) instead of executing hardware cuts.
      const feedPadding = '\r\n\r\n\r\n\r\n';
      await fs.writeFile(tempFile, textContent + feedPadding, 'utf-8');

      const psScript = cleanPrinter
        ? `Get-Content -LiteralPath $env:TEMP_PRINT_PATH -Raw | Out-Printer -Name $env:TEMP_PRINT_NAME`
        : `Get-Content -LiteralPath $env:TEMP_PRINT_PATH -Raw | Out-Printer`;

      await execFilePromise(
        'powershell.exe',
        ['-NoProfile', '-NoLogo', '-NonInteractive', '-WindowStyle', 'Hidden', '-ExecutionPolicy', 'Bypass', '-Command', psScript],
        {
          timeout: 12000,
          env: {
            ...process.env,
            TEMP_PRINT_PATH: tempFile,
            TEMP_PRINT_NAME: cleanPrinter,
          },
        }
      );

      return { success: true };
    } catch (err: any) {
      console.warn('Silent Windows print warning:', err?.message || err);
      return { success: false, message: err?.message || 'Windows silent print failed' };
    } finally {
      if (tempFile) {
        try {
          await fs.unlink(tempFile);
        } catch {
          // ignore
        }
      }
    }
  });
}

// ==========================================
// MONGODB 512 MB RETENTION & STORAGE ACTIONS
// ==========================================

export async function getDatabaseMetricsAction() {
  await assertAdminSession();
  return await getDatabaseStorageMetrics(getActiveOutletId());
}

export async function triggerDatabaseRetentionAction(forceCheck = false) {
  await assertAdminSession();
  return await runMongoRetentionCheck(getActiveOutletId(), forceCheck);
}
