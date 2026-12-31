import { EventEmitter } from 'events';
import Redis from 'ioredis';
import { getMongoDb, isMongoConfigured } from '../db/mongodb';
import { isQrReady, type QrReadinessRecord } from '../qr/readiness';

export type WaiterCallStatus = 'pending' | 'delivered' | 'expired' | 'unavailable';

export interface WaiterCallRecord {
  requestId: string;
  outletId: string;
  table: string;
  normalizedTable: string;
  subTable?: string;
  orderId: string;
  sessionId: string;
  timestamp: number;
  createdAt: number;
  expiresAt: number;
  status: WaiterCallStatus;
  deliveredAt?: number;
}

export const WAITER_CALL_COOLDOWN_SECONDS = 30;
export const WAITER_CALL_EXPIRY_MS = 60_000;
const POS_PRESENCE_TTL_SECONDS = 90;

interface GlobalWaiterState {
  redis?: Redis | null;
  emitter?: EventEmitter;
  cooldowns?: Map<string, { requestId: string; expiresAt: number }>;
  requests?: Map<string, WaiterCallRecord>;
  pendingByOutlet?: Map<string, Set<string>>;
  posLastSeen?: Map<string, number>;
  posStreamCounts?: Map<string, number>;
}

const g = globalThis as typeof globalThis & { __flowposWaiterState?: GlobalWaiterState };
if (!g.__flowposWaiterState) {
  g.__flowposWaiterState = {
    emitter: new EventEmitter(),
    cooldowns: new Map(),
    requests: new Map(),
    pendingByOutlet: new Map(),
    posLastSeen: new Map(),
    posStreamCounts: new Map(),
  };
  g.__flowposWaiterState.emitter!.setMaxListeners(200);
}
const state = g.__flowposWaiterState!;

function getRedis(): Redis | null {
  if (state.redis !== undefined) return state.redis;
  if (!process.env.REDIS_URL) {
    state.redis = null;
    return null;
  }
  try {
    state.redis = new Redis(process.env.REDIS_URL, {
      maxRetriesPerRequest: 2,
      connectTimeout: 4000,
    });
    state.redis.on('error', () => {});
  } catch {
    state.redis = null;
  }
  return state.redis;
}

function prefix(): string {
  return `restaurant:${process.env.RESTAURANT_ID || 'shifa-hotel'}:waiter_call`;
}

export function normalizeTableKey(table: string): string {
  return String(table || '')
    .trim()
    .toLowerCase()
    .replace(/^(table|tbl|t)\s*[-_:]*\s*/i, '')
    .replace(/^0+(\d+)/, '$1')
    .trim();
}

export async function touchPosPresence(outletId: string): Promise<void> {
  const now = Date.now();
  state.posLastSeen!.set(outletId, now);
  const r = getRedis();
  if (r) {
    try {
      await r.set(`${prefix()}:pos_seen:${outletId}`, String(now), 'EX', POS_PRESENCE_TTL_SECONDS);
    } catch {
      // non-fatal
    }
  }
}

export function incrementPosStreamCount(outletId: string, delta: 1 | -1): void {
  const cur = state.posStreamCounts!.get(outletId) || 0;
  const next = Math.max(0, cur + delta);
  state.posStreamCounts!.set(outletId, next);
  if (delta > 0) {
    state.posLastSeen!.set(outletId, Date.now());
  }
}

export async function isPosOnline(outletId: string): Promise<boolean> {
  if ((state.posStreamCounts!.get(outletId) || 0) > 0) return true;
  const localSeen = state.posLastSeen!.get(outletId) || 0;
  if (localSeen > 0 && Date.now() - localSeen <= POS_PRESENCE_TTL_SECONDS * 1000) {
    return true;
  }
  const r = getRedis();
  if (r) {
    try {
      const val = await r.get(`${prefix()}:pos_seen:${outletId}`);
      if (val && Date.now() - Number(val) <= POS_PRESENCE_TTL_SECONDS * 1000) {
        return true;
      }
    } catch {
      // ignore
    }
  }
  if (isMongoConfigured()) {
    try {
      const db = await getMongoDb();
      if (db) {
        const rec = await db.collection<QrReadinessRecord & { outletId: string }>('_qr_readiness').findOne({ outletId });
        if (rec && isQrReady(rec)) return true;
      }
    } catch {
      // ignore
    }
  }
  return false;
}

export async function acquireTableCooldown(
  outletId: string,
  normalizedTable: string,
  requestId: string,
): Promise<{ allowed: boolean; retryAfterSeconds: number }> {
  const r = getRedis();
  const key = `${prefix()}:cooldown:${outletId}:${normalizedTable}`;
  if (r) {
    try {
      const ok = await r.set(key, requestId, 'EX', WAITER_CALL_COOLDOWN_SECONDS, 'NX');
      if (ok === 'OK') {
        return { allowed: true, retryAfterSeconds: WAITER_CALL_COOLDOWN_SECONDS };
      }
      const ttl = await r.ttl(key);
      return { allowed: false, retryAfterSeconds: Math.max(1, ttl > 0 ? ttl : WAITER_CALL_COOLDOWN_SECONDS) };
    } catch {
      // fall back to in-memory atomic map
    }
  }

  const now = Date.now();
  const memKey = `${outletId}:${normalizedTable}`;
  const existing = state.cooldowns!.get(memKey);
  if (existing && existing.expiresAt > now) {
    return {
      allowed: false,
      retryAfterSeconds: Math.max(1, Math.ceil((existing.expiresAt - now) / 1000)),
    };
  }
  state.cooldowns!.set(memKey, {
    requestId,
    expiresAt: now + WAITER_CALL_COOLDOWN_SECONDS * 1000,
  });
  return { allowed: true, retryAfterSeconds: WAITER_CALL_COOLDOWN_SECONDS };
}

export async function saveWaiterCall(record: WaiterCallRecord): Promise<void> {
  state.requests!.set(record.requestId, record);
  if (record.status === 'pending') {
    const set = state.pendingByOutlet!.get(record.outletId) || new Set<string>();
    set.add(record.requestId);
    state.pendingByOutlet!.set(record.outletId, set);
  }

  const r = getRedis();
  if (r) {
    try {
      const ttlSec = Math.max(30, Math.ceil((record.expiresAt - Date.now()) / 1000) + 30);
      await r.set(`${prefix()}:req:${record.requestId}`, JSON.stringify(record), 'EX', ttlSec);
      if (record.status === 'pending') {
        const pendingKey = `${prefix()}:pending:${record.outletId}`;
        await r.hset(pendingKey, record.requestId, JSON.stringify(record));
        await r.expire(pendingKey, 180);
      }
    } catch {
      // non-fatal
    }
  }

  if (record.status === 'pending') {
    state.emitter!.emit(`pos:${record.outletId}`, record);
  }
}

export async function getWaiterCall(requestId: string): Promise<WaiterCallRecord | null> {
  const now = Date.now();
  let rec: WaiterCallRecord | null = state.requests!.get(requestId) || null;

  const r = getRedis();
  if (r) {
    try {
      const raw = await r.get(`${prefix()}:req:${requestId}`);
      if (raw) {
        const parsed = JSON.parse(raw) as WaiterCallRecord;
        if (!rec || parsed.status === 'delivered' || (parsed.deliveredAt && !rec.deliveredAt)) {
          rec = parsed;
          state.requests!.set(requestId, parsed);
        }
      }
    } catch {
      // ignore
    }
  }

  if (!rec) return null;
  if (rec.status === 'pending' && now > rec.expiresAt) {
    rec = { ...rec, status: 'expired' };
    state.requests!.set(requestId, rec);
  }
  return rec;
}

export async function listPendingWaiterCalls(outletId: string): Promise<WaiterCallRecord[]> {
  const now = Date.now();
  const byId = new Map<string, WaiterCallRecord>();

  const memIds = state.pendingByOutlet!.get(outletId);
  if (memIds) {
    for (const id of Array.from(memIds)) {
      const rec = state.requests!.get(id);
      if (!rec || rec.status !== 'pending' || now > rec.expiresAt) {
        memIds.delete(id);
        continue;
      }
      byId.set(id, rec);
    }
  }

  const r = getRedis();
  if (r) {
    try {
      const pendingKey = `${prefix()}:pending:${outletId}`;
      const all = await r.hgetall(pendingKey);
      for (const [id, raw] of Object.entries(all || {})) {
        try {
          const rec = JSON.parse(raw) as WaiterCallRecord;
          if (!rec || rec.status !== 'pending' || now > rec.expiresAt) {
            await r.hdel(pendingKey, id).catch(() => {});
            continue;
          }
          byId.set(id, rec);
        } catch {
          await r.hdel(pendingKey, id).catch(() => {});
        }
      }
    } catch {
      // ignore
    }
  }

  return Array.from(byId.values()).sort((a, b) => a.createdAt - b.createdAt);
}

export async function acknowledgeWaiterCall(
  requestId: string,
  outletId: string,
): Promise<WaiterCallRecord | null> {
  const existing = await getWaiterCall(requestId);
  if (!existing || existing.outletId !== outletId) return null;

  const now = Date.now();
  if (existing.status === 'expired' || now > existing.expiresAt) {
    const expiredRec: WaiterCallRecord = { ...existing, status: 'expired' };
    state.requests!.set(requestId, expiredRec);
    state.emitter!.emit(`req:${requestId}`, expiredRec);
    return expiredRec;
  }

  const deliveredRec: WaiterCallRecord = {
    ...existing,
    status: 'delivered',
    deliveredAt: existing.deliveredAt || now,
  };
  state.requests!.set(requestId, deliveredRec);
  state.pendingByOutlet!.get(outletId)?.delete(requestId);

  const r = getRedis();
  if (r) {
    try {
      await r.set(`${prefix()}:req:${requestId}`, JSON.stringify(deliveredRec), 'EX', 120);
      await r.hdel(`${prefix()}:pending:${outletId}`, requestId);
    } catch {
      // ignore
    }
  }

  state.emitter!.emit(`req:${requestId}`, deliveredRec);
  return deliveredRec;
}

export function subscribePosWaiterCalls(
  outletId: string,
  listener: (record: WaiterCallRecord) => void,
): () => void {
  const eventName = `pos:${outletId}`;
  state.emitter!.on(eventName, listener);
  return () => {
    state.emitter!.off(eventName, listener);
  };
}

export function subscribeRequestStatus(
  requestId: string,
  listener: (record: WaiterCallRecord) => void,
): () => void {
  const eventName = `req:${requestId}`;
  state.emitter!.on(eventName, listener);
  return () => {
    state.emitter!.off(eventName, listener);
  };
}
