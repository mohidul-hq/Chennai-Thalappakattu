import { describe, expect, it } from 'vitest';
import {
  acquireTableCooldown,
  acknowledgeWaiterCall,
  getWaiterCall,
  incrementPosStreamCount,
  isPosOnline,
  listPendingWaiterCalls,
  normalizeTableKey,
  saveWaiterCall,
  type WaiterCallRecord,
} from './waiterCallStore';

describe('waiterCallStore', () => {
  it('normalizes table numbers consistently across formats', () => {
    expect(normalizeTableKey('Table 06')).toBe('6');
    expect(normalizeTableKey('T-6')).toBe('6');
    expect(normalizeTableKey('6')).toBe('6');
    expect(normalizeTableKey('tbl 12')).toBe('12');
  });

  it('enforces atomic table-wise 30s cooldown while allowing other tables', async () => {
    const outlet = `test-outlet-${Date.now()}`;
    const first = await acquireTableCooldown(outlet, '6', 'req-1');
    expect(first.allowed).toBe(true);

    const second = await acquireTableCooldown(outlet, '6', 'req-2');
    expect(second.allowed).toBe(false);
    expect(second.retryAfterSeconds).toBeGreaterThan(0);

    const otherTable = await acquireTableCooldown(outlet, '7', 'req-3');
    expect(otherTable.allowed).toBe(true);
  });

  it('tracks POS online presence, delivers pending calls, and acknowledges delivery', async () => {
    const outlet = `test-pos-${Date.now()}`;
    expect(await isPosOnline(outlet)).toBe(false);

    incrementPosStreamCount(outlet, 1);
    expect(await isPosOnline(outlet)).toBe(true);

    const now = Date.now();
    const record: WaiterCallRecord = {
      requestId: `req-live-${now}`,
      outletId: outlet,
      table: 'Table 6',
      normalizedTable: '6',
      subTable: 'TT1',
      orderId: 'ORD-100001',
      sessionId: 'tok-1',
      timestamp: now,
      createdAt: now,
      expiresAt: now + 60_000,
      status: 'pending',
    };
    await saveWaiterCall(record);

    const pending = await listPendingWaiterCalls(outlet);
    expect(pending.some((p) => p.requestId === record.requestId)).toBe(true);

    const acked = await acknowledgeWaiterCall(record.requestId, outlet);
    expect(acked?.status).toBe('delivered');
    expect(acked?.deliveredAt).toBeTypeOf('number');

    const pendingAfter = await listPendingWaiterCalls(outlet);
    expect(pendingAfter.some((p) => p.requestId === record.requestId)).toBe(false);

    incrementPosStreamCount(outlet, -1);
  });

  it('expires stale requests and never marks expired requests as delivered', async () => {
    const outlet = `test-exp-${Date.now()}`;
    const past = Date.now() - 10_000;
    const record: WaiterCallRecord = {
      requestId: `req-exp-${past}`,
      outletId: outlet,
      table: 'Table 4',
      normalizedTable: '4',
      orderId: 'ORD-100002',
      sessionId: 'tok-2',
      timestamp: past,
      createdAt: past,
      expiresAt: past + 1000,
      status: 'pending',
    };
    await saveWaiterCall(record);

    const fetched = await getWaiterCall(record.requestId);
    expect(fetched?.status).toBe('expired');

    const acked = await acknowledgeWaiterCall(record.requestId, outlet);
    expect(acked?.status).toBe('expired');
  });
});
