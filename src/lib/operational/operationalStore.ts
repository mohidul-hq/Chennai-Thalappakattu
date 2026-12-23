'use client';

import { getLatestOrderTimestamp, getOrders } from '@/app/actions';
import { getSqliteActiveOrders, isElectronDesktop } from '@/lib/electronSqlite';
import { mergeWithOfflineOrders } from '@/lib/offline/offlineSync';
import {
  mergeOperationalOrders,
  orderKey,
  type OperationalOrder,
} from './orderState';

export type OperationalSnapshot = {
  orders: OperationalOrder[];
  revision: number;
  lastReconciledAt: number;
};

type Listener = (snapshot: OperationalSnapshot) => void;

function sqliteToPosOrder(order: Awaited<ReturnType<typeof getSqliteActiveOrders>>[number]): OperationalOrder {
  return {
    id: order.id,
    idempotencyKey: order.idempotencyKey,
    tableNumber: order.tableNumber || undefined,
    seatNumber: order.seatNumber,
    orderType: order.orderType,
    status: order.status,
    source: order.source,
    businessDateKey: order.businessDateKey,
    subtotal: order.subtotal,
    discountAmount: order.discountAmount,
    taxAmount: order.taxAmount,
    packingCharge: order.packingCharge,
    roundOff: order.roundOff,
    totalAmount: order.totalAmount,
    paymentMode: order.paymentMode,
    isSettled: order.isSettled,
    createdAt: order.createdAt,
    updatedAt: order.updatedAt,
    settledAt: order.settledAt || undefined,
    cancelledAt: order.cancelledAt || undefined,
    invoiceNo: order.invoiceId?.replace(/^INV-/, '') || undefined,
    items: order.items,
  };
}

class OperationalStore {
  private orders: OperationalOrder[] = [];
  private tombstones = new Map<string, number>();
  private revision = 0;
  private lastReconciledAt = 0;
  private lastRemoteTimestamp = '0';
  private listeners = new Set<Listener>();
  private inflight: Promise<void> | null = null;
  private pollTimer: ReturnType<typeof setInterval> | null = null;
  private subscriberCount = 0;
  private channel: BroadcastChannel | null = null;
  private readonly POLL_INTERVAL = 10000; // 10 seconds (reduced from 15s for faster updates)
  private readonly CACHE_TTL = 6000; // 6 seconds in-memory cache TTL

  getSnapshot(): OperationalSnapshot {
    return {
      orders: this.orders,
      revision: this.revision,
      lastReconciledAt: this.lastReconciledAt,
    };
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    this.subscriberCount += 1;
    listener(this.getSnapshot());
    this.ensurePolling();
    void this.reconcile(true);
    return () => {
      this.listeners.delete(listener);
      this.subscriberCount = Math.max(0, this.subscriberCount - 1);
      if (this.subscriberCount === 0) this.stopPolling();
    };
  }

  /**
   * Ingests a full remote snapshot (e.g. from a manual refresh) through the
   * tombstone-aware merge, so stale cloud data can never resurrect settled
   * or cancelled orders into active views.
   */
  reconcileRemoteSnapshot(remote: OperationalOrder[]): void {
    const merged = mergeOperationalOrders({
      local: [],
      remote: remote || [],
      tombstones: this.tombstones,
    });
    this.orders = merged.orders;
    this.tombstones = merged.tombstones;
    this.revision += 1;
    this.notify();
  }

  applyLocalCommit(nextOrders: OperationalOrder | OperationalOrder[]): void {
    const incoming = Array.isArray(nextOrders) ? nextOrders : [nextOrders];
    const merged = mergeOperationalOrders({
      local: incoming,
      remote: this.orders,
      tombstones: this.tombstones,
    });
    this.orders = merged.orders;
    this.tombstones = merged.tombstones;
    this.revision += 1;
    this.notify();
    this.broadcastLocalChange();
  }

  private notify(): void {
    const snapshot = this.getSnapshot();
    this.listeners.forEach((listener) => {
      try {
        listener(snapshot);
      } catch (error) {
        console.warn('Operational store listener failed:', error);
      }
    });
  }

  private broadcastLocalChange(): void {
    try {
      if (!this.channel && typeof window !== 'undefined' && 'BroadcastChannel' in window) {
        this.channel = new BroadcastChannel('hotel_pos_operational');
      }
      this.channel?.postMessage({ type: 'LOCAL_COMMIT', revision: this.revision });
    } catch {
      // ignore
    }
  }

  private ensurePolling(): void {
    if (this.pollTimer || typeof window === 'undefined') return;
    this.pollTimer = setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      void this.reconcile(false);
    }, this.POLL_INTERVAL);

    if ('BroadcastChannel' in window && !this.channel) {
      this.channel = new BroadcastChannel('hotel_pos_operational');
      this.channel.onmessage = () => {
        void this.reconcile(false);
      };
    }

    document.addEventListener('visibilitychange', this.onVisibility);
  }

  private stopPolling(): void {
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
    document.removeEventListener('visibilitychange', this.onVisibility);
  }

  private onVisibility = () => {
    if (!document.hidden) void this.reconcile(false);
  };

  async reconcile(force = false): Promise<void> {
    if (this.inflight) return this.inflight;
    this.inflight = this.reconcileInternal(force).finally(() => {
      this.inflight = null;
    });
    return this.inflight;
  }

  private async reconcileInternal(force: boolean): Promise<void> {
    const electron = isElectronDesktop();
    let local: OperationalOrder[] = this.orders;
    if (electron) {
      try {
        const sqliteOrders = await getSqliteActiveOrders({ limit: 200, includeSettled: false });
        local = sqliteOrders.map(sqliteToPosOrder);
      } catch (error) {
        console.warn('SQLite active-order read failed:', error);
      }
    }

    let remote: OperationalOrder[] = [];
    const online = typeof navigator === 'undefined' ? true : navigator.onLine;
    if (online) {
      try {
        const timestamp = await getLatestOrderTimestamp();
        if (force || this.lastRemoteTimestamp === '0' || timestamp !== this.lastRemoteTimestamp) {
          const serverOrders = await getOrders();
          remote = electron
            ? (serverOrders || [])
            : await mergeWithOfflineOrders(serverOrders || []);
          this.lastRemoteTimestamp = timestamp;
        } else {
          remote = [];
        }
      } catch {
        remote = [];
      }
    }

    const merged = mergeOperationalOrders({
      local,
      remote,
      tombstones: this.tombstones,
    });
    this.orders = merged.orders;
    this.tombstones = merged.tombstones;
    this.revision += 1;
    this.lastReconciledAt = Date.now();
    this.notify();
  }
}

export const operationalStore = new OperationalStore();

export function bindOperationalOrders(
  setOrders: (orders: OperationalOrder[]) => void,
): () => void {
  return operationalStore.subscribe((snapshot) => {
    setOrders(snapshot.orders);
  });
}

export function tombstoneOrderIds(orderIds: string[], timestamp = Date.now()): void {
  operationalStore.applyLocalCommit(
    orderIds.filter(Boolean).map((id) => ({
      id,
      isSettled: true,
      status: 'Completed',
      updatedAt: timestamp,
      settledAt: timestamp,
    })),
  );
}