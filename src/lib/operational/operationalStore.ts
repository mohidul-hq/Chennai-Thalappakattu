'use client';

import {
  getSqliteActiveOrders,
  isElectronDesktop,
  syncCatalogToSqlite,
  upsertRemoteOrdersInSqlite,
} from '@/lib/electronSqlite';
import { getLatestOrderTimestamp, getOrders } from '@/app/actions';
import { mergeWithOfflineOrders } from '@/lib/offline/offlineSync';
import { runAutoBackupIfDue } from '@/lib/offline/manualBackup';
import {
  mergeOperationalOrders,
  type OperationalOrder,
} from './orderState';

export type OperationalSnapshot = {
  orders: OperationalOrder[];
  revision: number;
  lastReconciledAt: number;
};

type Listener = (snapshot: OperationalSnapshot) => void;

const LS_LAST_PULL_KEY = 'flowpos_last_remote_pull_ts';
const LS_LAST_CATALOG_PULL_KEY = 'flowpos_last_catalog_pull_ts';

function sqliteToPosOrder(order: Awaited<ReturnType<typeof getSqliteActiveOrders>>[number]): OperationalOrder {
  const seatNumber = order.seatNumber || null;
  const customerName = order.customerName || seatNumber || undefined;
  return {
    id: order.id,
    idempotencyKey: order.idempotencyKey,
    tableNumber: order.tableNumber || undefined,
    seatNumber,
    customerName,
    customerPhone: order.customerPhone || undefined,
    waiterName: order.waiterName || undefined,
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
    splitPayment: order.splitPayment || undefined,
    notes: order.notes || undefined,
    cancelReason: order.cancelReason || undefined,
    guestCount: order.guestCount ?? undefined,
    tokenNumber: order.tokenNumber || undefined,
    kotBatches: order.kotBatches || undefined,
    isSettled: order.isSettled,
    createdAt: order.createdAt,
    updatedAt: order.updatedAt,
    settledAt: order.settledAt || undefined,
    cancelledAt: order.cancelledAt || undefined,
    invoiceNo: order.invoiceNo || order.invoiceId?.replace(/^INV-/, '') || undefined,
    items: order.items,
  };
}

function computeOrdersSignature(orders: OperationalOrder[]): string {
  if (!orders || orders.length === 0) return '0';
  let sig = `${orders.length}`;
  for (const o of orders) {
    const itemsSig = Array.isArray(o.items)
      ? o.items.map((it: any) => `${it.id || ''}:${it.quantity || 1}:${it.price || 0}:${it.isVoided ? 1 : 0}`).join(';')
      : '';
    sig += `|${o.id}:${o.status}:${o.isSettled ? 1 : 0}:${o.updatedAt || 0}:${o.totalAmount || 0}:${o.discountAmount || 0}:${o.paymentMode || ''}:${o.tableNumber || ''}:${o.seatNumber || ''}:${o.kotPrintCount || 0}:${o.printCount || 0}:[${itemsSig}]`;
  }
  return sig;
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
  private backupSyncTimer: ReturnType<typeof setInterval> | null = null;
  private subscriberCount = 0;
  private channel: BroadcastChannel | null = null;
  private readonly POLL_INTERVAL = 15000;
  private readonly CLOUD_BACKUP_CHECK_INTERVAL = 30 * 60 * 1000; // 30 minutes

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
   * Ingests a remote snapshot through tombstone-aware merge.
   * On Electron desktop, remote orders are also persisted into SQLite without echoing back.
   */
  reconcileRemoteSnapshot(remote: OperationalOrder[]): void {
    if (isElectronDesktop() && Array.isArray(remote) && remote.length > 0) {
      void upsertRemoteOrdersInSqlite(remote).catch(() => {});
    }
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
      if (!isElectronDesktop() && typeof document !== 'undefined' && document.hidden) return;
      void this.reconcile(false);
    }, this.POLL_INTERVAL);

    if (!this.backupSyncTimer) {
      // Automatic background cloud backup & full reconciliation check every 30 minutes
      this.backupSyncTimer = setInterval(() => {
        void this.reconcile(true);
        void runAutoBackupIfDue();
      }, this.CLOUD_BACKUP_CHECK_INTERVAL);
    }

    if ('BroadcastChannel' in window && !this.channel) {
      this.channel = new BroadcastChannel('hotel_pos_operational');
      this.channel.onmessage = () => {
        void this.reconcile(false);
      };
    }

    document.addEventListener('visibilitychange', this.onVisibility);
    window.addEventListener('online', this.onOnline);
  }

  private stopPolling(): void {
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
    if (this.backupSyncTimer) {
      clearInterval(this.backupSyncTimer);
      this.backupSyncTimer = null;
    }
    document.removeEventListener('visibilitychange', this.onVisibility);
    window.removeEventListener('online', this.onOnline);
  }

  private onVisibility = () => {
    if (!document.hidden) void this.reconcile(false);
  };

  private onOnline = () => {
    void this.reconcile(false);
  };

  async reconcile(force = false): Promise<void> {
    if (this.inflight) return this.inflight;
    this.inflight = this.reconcileInternal(force).finally(() => {
      this.inflight = null;
    });
    return this.inflight;
  }

  /**
   * Pulls incoming online/QR orders (and periodic catalog snapshots) from MongoDB
   * into local SQLite without re-queuing them into sync_outbox.
   */
  private async pullRemoteIntoSqlite(force: boolean): Promise<boolean> {
    if (typeof window === 'undefined' || !isElectronDesktop()) return false;
    if (typeof navigator !== 'undefined' && !navigator.onLine) return false;

    try {
      const lastPullRaw = localStorage.getItem(LS_LAST_PULL_KEY);
      const lastPull = force ? 0 : (Number(lastPullRaw) || 0);
      const lastCatRaw = Number(localStorage.getItem(LS_LAST_CATALOG_PULL_KEY) || '0');
      const shouldPullCatalog = force || (Date.now() - lastCatRaw > 5 * 60 * 1000);

      let cursor: string | null = null;
      let hasMore = true;
      let page = 0;
      let latestServerTime = 0;
      let allPersisted = true;

      while (hasMore && page < 20) {
        const cursorQ = cursor ? `&cursor=${encodeURIComponent(cursor)}` : '';
        const catQ = page === 0 && shouldPullCatalog ? '1' : '0';
        const url = `/api/sync/pull?since=${lastPull}&includeCatalog=${catQ}${cursorQ}&limit=200&_t=${Date.now()}`;
        const res: Response = await fetch(url, {
          method: 'GET',
          headers: { 'Cache-Control': 'no-store' },
        });
        if (!res.ok) return false;
        const data: any = await res.json();
        if (!data?.success || !data?.connected) return false;

        if (Array.isArray(data.orders) && data.orders.length > 0) {
          const upRes = await upsertRemoteOrdersInSqlite(data.orders);
          if (!upRes?.ok) {
            allPersisted = false;
            break;
          }
        }

        if (page === 0 && data.catalog && (Array.isArray(data.catalog.categories) || Array.isArray(data.catalog.items))) {
          await syncCatalogToSqlite(data.catalog);
          localStorage.setItem(LS_LAST_CATALOG_PULL_KEY, String(Date.now()));
        }

        if (Array.isArray(data.waiterCalls) && data.waiterCalls.length > 0 && typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('flowpos:waiter-calls', { detail: data.waiterCalls }));
        }

        if (Number(data.serverTime) > latestServerTime) {
          latestServerTime = Number(data.serverTime);
        }
        hasMore = Boolean(data.hasMore && data.nextCursor);
        cursor = data.nextCursor || null;
        page += 1;
      }

      if (allPersisted && latestServerTime > 0) {
        localStorage.setItem(LS_LAST_PULL_KEY, String(latestServerTime));
      }
      return allPersisted;
    } catch {
      return false;
    }
  }

  private async reconcileInternal(force: boolean): Promise<void> {
    const electron = isElectronDesktop();
    const online = typeof navigator === 'undefined' ? true : navigator.onLine;

    if (electron) {
      // 1. Pull any new/updated online orders from server (MongoDB) -> local SQLite
      if (online) {
        await this.pullRemoteIntoSqlite(force);
      }

      // 2. Read authoritative operational state strictly from local SQLite
      let local: OperationalOrder[] = this.orders;
      try {
        const sqliteOrders = await getSqliteActiveOrders({ limit: 500, includeSettled: false });
        local = sqliteOrders.map(sqliteToPosOrder);
      } catch (error) {
        console.warn('SQLite active-order read failed:', error);
      }

      const merged = mergeOperationalOrders({
        local,
        remote: [],
        tombstones: this.tombstones,
      });
      const prevSig = computeOrdersSignature(this.orders);
      const nextSig = computeOrdersSignature(merged.orders);
      this.orders = merged.orders;
      this.tombstones = merged.tombstones;
      this.lastReconciledAt = Date.now();
      if (prevSig !== nextSig || this.revision === 0) {
        this.revision += 1;
        this.notify();
      }
      return;
    }

    // Web/Browser mode: fetch from server actions
    let remote: OperationalOrder[] = [];
    if (online) {
      try {
        const timestamp = await getLatestOrderTimestamp();
        if (force || this.lastRemoteTimestamp === '0' || timestamp !== this.lastRemoteTimestamp) {
          const serverOrders = await getOrders();
          remote = await mergeWithOfflineOrders(serverOrders || []);
          this.lastRemoteTimestamp = timestamp;
        }
      } catch {
        remote = [];
      }
    }

    const merged = mergeOperationalOrders({
      local: this.orders,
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
