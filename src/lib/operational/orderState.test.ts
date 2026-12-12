import { describe, expect, it } from 'vitest';
import { isActiveOperationalOrder, mergeOperationalOrders } from './orderState';

describe('operational order merge', () => {
  it('keeps a locally settled dine-in order out of active views when stale remote data arrives later', () => {
    const local = [{
      id: 'ORD-100',
      tableNumber: 'T4',
      status: 'Completed',
      isSettled: true,
      paymentMode: 'Cash',
      updatedAt: 2_000,
      settledAt: 2_000,
    }];
    const remote = [{
      id: 'ORD-100',
      tableNumber: 'T4',
      status: 'Preparing',
      isSettled: false,
      paymentMode: 'Pending',
      updatedAt: 1_000,
    }];

    const merged = mergeOperationalOrders({ local, remote });
    expect(merged.orders.find((order) => order.id === 'ORD-100')).toBeUndefined();
    expect(merged.tombstones.get('ORD-100')).toBe(2_000);
  });

  it('does not restore a tombstoned order from an out-of-order poll', () => {
    const merged = mergeOperationalOrders({
      local: [],
      remote: [{
        id: 'ORD-200',
        status: 'New',
        isSettled: false,
        updatedAt: 500,
      }],
      tombstones: new Map([['ORD-200', 800]]),
    });
    expect(merged.orders).toHaveLength(0);
  });

  it('treats completed paid orders as inactive', () => {
    expect(isActiveOperationalOrder({
      id: 'ORD-300',
      status: 'Completed',
      paymentMode: 'UPI',
      isSettled: false,
    })).toBe(false);
  });

  it('keeps newer remote updates when they are still active', () => {
    const merged = mergeOperationalOrders({
      local: [{ id: 'ORD-400', status: 'New', updatedAt: 10, items: [{ name: 'Old' }] }],
      remote: [{ id: 'ORD-400', status: 'Preparing', updatedAt: 20, items: [{ name: 'New' }] }],
    });
    expect(merged.orders[0]?.status).toBe('Preparing');
  });
});
