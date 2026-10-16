import { NetworkStatus, SyncResult } from './types';
import { OfflineStorage } from './offlineStorage';
import { syncOfflineOrders, syncOfflineStatusUpdates } from '@/app/actions';

export interface OfflineSyncState {
  status: NetworkStatus;
  pendingCount: number;
  lastSyncTime: number | null;
  lastError: string | null;
}

type SyncListener = (state: OfflineSyncState) => void;

class OfflineSyncEngine {
  private status: NetworkStatus = 'online';
  private pendingCount = 0;
  private lastSyncTime: number | null = null;
  private lastError: string | null = null;
  private listeners: Set<SyncListener> = new Set();
  private isSyncing = false;
  private heartbeatTimer: any = null;
  private channel: BroadcastChannel | null = null;

  constructor() {
    if (typeof window !== 'undefined') {
      this.status = navigator.onLine ? 'online' : 'offline';
      this.initListeners();
      this.refreshPendingCount();

      // Broadcast channel for multi-tab synchronization
      try {
        if ('BroadcastChannel' in window) {
          this.channel = new BroadcastChannel('hotel_pos_offline_channel');
          this.channel.onmessage = (event) => {
            if (event.data?.type === 'QUEUE_CHANGED') {
              this.refreshPendingCount();
            } else if (event.data?.type === 'SYNC_TRIGGERED') {
              this.refreshPendingCount();
            }
          };
        }
      } catch {
        // BroadcastChannel unavailable
      }

      // Initial check & auto-sync if back online
      setTimeout(() => {
        if (navigator.onLine) {
          this.triggerSync();
        }
      }, 2000);
    }
  }

  private initListeners() {
    window.addEventListener('online', () => {
      this.status = 'online';
      this.notify();
      this.triggerSync();
    });

    window.addEventListener('offline', () => {
      this.status = 'offline';
      this.notify();
    });

    // Heartbeat check every 20 seconds
    this.heartbeatTimer = setInterval(() => {
      this.checkHeartbeat();
    }, 20000);
  }

  /**
   * Lightweight connection probe to verify actual server reachability.
   */
  async checkHeartbeat(): Promise<boolean> {
    if (typeof window === 'undefined') return false;
    if (!navigator.onLine) {
      if (this.status !== 'offline') {
        this.status = 'offline';
        this.notify();
      }
      return false;
    }

    try {
      // Fast probe to server with 3-second timeout
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 3500);

      const res = await fetch('/api/orders', {
        method: 'OPTIONS',
        headers: { 'Cache-Control': 'no-cache' },
        signal: controller.signal,
      }).catch(() => null);

      clearTimeout(timeoutId);

      const isReachable = res ? true : false;
      const prevStatus = this.status;
      this.status = isReachable ? 'online' : 'offline';

      if (prevStatus !== this.status) {
        this.notify();
        if (this.status === 'online') {
          this.triggerSync();
        }
      }
      return isReachable;
    } catch {
      if (this.status !== 'offline') {
        this.status = 'offline';
        this.notify();
      }
      return false;
    }
  }

  /**
   * Recalculate total unsynced items across orders and status mutations.
   */
  async refreshPendingCount(): Promise<number> {
    try {
      const orders = await OfflineStorage.getOfflineOrdersQueue();
      const statusUpdates = await OfflineStorage.getOfflineStatusQueue();
      this.pendingCount = orders.length + statusUpdates.length;
      this.notify();
      return this.pendingCount;
    } catch {
      return this.pendingCount;
    }
  }

  /**
   * Broadcast queue change to other open browser tabs.
   */
  broadcastQueueChange() {
    this.refreshPendingCount();
    try {
      this.channel?.postMessage({ type: 'QUEUE_CHANGED', timestamp: Date.now() });
    } catch {
      // ignore
    }
  }

  /**
   * Trigger the FIFO auto-sync reconciliation workflow.
   */
  async triggerSync(): Promise<SyncResult> {
    if (this.isSyncing) {
      return { success: false, syncedOrdersCount: 0, syncedStatusCount: 0, errors: ['Sync already in progress'] };
    }

    const currentCount = await this.refreshPendingCount();
    if (currentCount === 0) {
      this.status = 'online';
      this.notify();
      return { success: true, syncedOrdersCount: 0, syncedStatusCount: 0, errors: [] };
    }

    this.isSyncing = true;
    this.status = 'syncing';
    this.notify();

    let syncedOrdersCount = 0;
    let syncedStatusCount = 0;
    const errors: string[] = [];

    try {
      // 1. Reconcile Queued Offline Orders
      const pendingOrders = await OfflineStorage.getOfflineOrdersQueue();
      if (pendingOrders.length > 0) {
        const syncResponse = await syncOfflineOrders(pendingOrders);
        if (syncResponse?.success) {
          const successfullyHandled = new Set([
            ...(syncResponse.syncedIds || []),
            ...(syncResponse.alreadyExistsIds || []),
          ]);

          for (const order of pendingOrders) {
            if (successfullyHandled.has(order.id) || successfullyHandled.has(order.idempotencyKey)) {
              await OfflineStorage.removeOfflineOrder(order.id);
              syncedOrdersCount++;
            }
          }

          if (syncResponse.errors && syncResponse.errors.length > 0) {
            errors.push(...syncResponse.errors);
          }
        } else {
          const errMsg = (syncResponse as any)?.error || (syncResponse?.errors?.join(', ')) || 'Order sync failed on server';
          errors.push(errMsg);
        }
      }

      // 2. Reconcile Queued Status Updates
      const pendingStatus = await OfflineStorage.getOfflineStatusQueue();
      if (pendingStatus.length > 0) {
        const statusResponse = await syncOfflineStatusUpdates(pendingStatus);
        if (statusResponse?.success) {
          const handledStatusIds = new Set(statusResponse.syncedIds || []);
          for (const update of pendingStatus) {
            if (handledStatusIds.has(update.id)) {
              await OfflineStorage.removeOfflineStatusUpdate(update.id);
              syncedStatusCount++;
            }
          }
        }
      }

      this.lastSyncTime = Date.now();
      this.lastError = errors.length > 0 ? errors.join(', ') : null;
      this.status = 'online';
    } catch (err: any) {
      console.warn('Network sync attempt failed, will retry later:', err);
      this.lastError = err?.message || 'Network sync error';
      this.status = 'offline';
    } finally {
      this.isSyncing = false;
      await this.refreshPendingCount();
      this.notify();
      try {
        this.channel?.postMessage({ type: 'SYNC_TRIGGERED', timestamp: Date.now() });
      } catch {
        // ignore
      }
    }

    return {
      success: errors.length === 0,
      syncedOrdersCount,
      syncedStatusCount,
      errors,
    };
  }

  getState(): OfflineSyncState {
    return {
      status: this.status,
      pendingCount: this.pendingCount,
      lastSyncTime: this.lastSyncTime,
      lastError: this.lastError,
    };
  }

  subscribe(listener: SyncListener): () => void {
    this.listeners.add(listener);
    listener(this.getState());
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify() {
    const state = this.getState();
    this.listeners.forEach((listener) => {
      try {
        listener(state);
      } catch (e) {
        console.error('OfflineSync listener error:', e);
      }
    });
  }

  destroy() {
    if (this.heartbeatTimer) clearInterval(this.heartbeatTimer);
    if (this.channel) this.channel.close();
  }
}

// Global singleton instance for the client application
export const offlineSyncEngine = new OfflineSyncEngine();

/**
 * Merges server orders with local pending offline orders so staff see local orders immediately.
 */
export async function mergeWithOfflineOrders(serverOrders: any[]): Promise<any[]> {
  try {
    const offlineQueue = await OfflineStorage.getOfflineOrdersQueue();
    if (!offlineQueue || offlineQueue.length === 0) return serverOrders || [];
    const existingIds = new Set((serverOrders || []).map((o: any) => String(o.id || '').toUpperCase()));
    const unSynced = offlineQueue.filter((off: any) => !existingIds.has(String(off.id || '').toUpperCase()));
    return [...unSynced, ...(serverOrders || [])];
  } catch {
    return serverOrders || [];
  }
}
