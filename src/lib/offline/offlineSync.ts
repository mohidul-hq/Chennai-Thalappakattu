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
  private consecutiveFailures = 0;
  private autoSyncDebounceTimer: any = null;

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
              this.refreshPendingCount().then((count) => {
                if (count > 0 && this.status === 'online' && !this.isSyncing) {
                  this.scheduleAutoSync();
                }
              });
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
          this.checkHeartbeat(true);
        }
      }, 1500);
    }
  }

  private initListeners() {
    window.addEventListener('online', () => {
      this.consecutiveFailures = 0;
      this.status = 'online';
      this.notify();
      this.scheduleAutoSync();
    });

    window.addEventListener('offline', () => {
      this.consecutiveFailures = Math.max(this.consecutiveFailures, 2);
      this.status = 'offline';
      this.notify();
    });

    // Heartbeat check every 25 seconds
    this.heartbeatTimer = setInterval(() => {
      this.checkHeartbeat();
    }, 25000);
  }

  /**
   * Resilient connection probe to verify actual server reachability.
   * Eliminates false-positive 'offline' drops when internet is connected.
   */
  async checkHeartbeat(force = false): Promise<boolean> {
    if (typeof window === 'undefined') return false;

    // 1. Hardware/OS level offline: if navigator.onLine is false, definitely offline.
    if (!navigator.onLine) {
      this.consecutiveFailures = Math.max(this.consecutiveFailures, 2);
      if (this.status !== 'offline') {
        this.status = 'offline';
        this.notify();
      }
      return false;
    }

    // Helper probe using lightweight /api/ping
    const probe = async (timeoutMs: number): Promise<boolean> => {
      try {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

        const res = await fetch(`/api/ping?_t=${Date.now()}`, {
          method: 'GET',
          headers: { 'Cache-Control': 'no-cache' },
          signal: controller.signal,
        });

        clearTimeout(timeoutId);
        return res.ok || (res.status >= 200 && res.status < 400);
      } catch {
        return false;
      }
    };

    // First probe attempt with 5000ms timeout
    let isReachable = await probe(5000);

    // If first probe failed, BUT navigator.onLine is true, retry once before jumping to conclusions!
    // Transient network lag, WiFi packet drops, or dev server compiles shouldn't falsely trip offline!
    if (!isReachable && navigator.onLine) {
      await new Promise((r) => setTimeout(r, 1000));
      isReachable = await probe(6000);
    }

    const prevStatus = this.status;

    if (isReachable) {
      this.consecutiveFailures = 0;
      this.status = 'online';
      if (prevStatus !== 'online') {
        this.notify();
        this.scheduleAutoSync();
      } else if (this.pendingCount > 0 && !this.isSyncing) {
        this.scheduleAutoSync();
      }
      return true;
    } else {
      this.consecutiveFailures += 1;
      // Only switch status to offline after 2 consecutive failed heartbeat cycles (or if forced)
      // to eliminate flickering during minor internet spikes!
      if (this.consecutiveFailures >= 2 || force) {
        if (this.status !== 'offline') {
          this.status = 'offline';
          this.notify();
        }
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
   * Schedules a debounced auto-sync attempt when back online.
   */
  private scheduleAutoSync(delayMs = 600) {
    if (this.autoSyncDebounceTimer) {
      clearTimeout(this.autoSyncDebounceTimer);
    }
    this.autoSyncDebounceTimer = setTimeout(() => {
      if (this.status === 'online' && !this.isSyncing) {
        this.triggerSync();
      }
    }, delayMs);
  }

  /**
   * Broadcast queue change to other open browser tabs and trigger auto-sync if online.
   */
  broadcastQueueChange() {
    this.refreshPendingCount().then((count) => {
      if (count > 0 && this.status === 'online' && !this.isSyncing) {
        this.scheduleAutoSync();
      }
    });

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
            } else {
              // Track failed attempts and preserve order in storage (never delete paid customer orders)
              const attempts = (order.syncAttempts || 0) + 1;
              order.syncAttempts = attempts;
              if (attempts >= 5) {
                console.warn(`Order ${order.id} failed to sync 5 times. Preserved for manual reconciliation:`, order);
                order.syncFailed = true;
                order.lastSyncError = syncResponse.errors?.join(', ') || 'Sync failed on server';
              }
              await OfflineStorage.saveOfflineOrder(order);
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
            } else {
              const attempts = (update.syncAttempts || 0) + 1;
              update.syncAttempts = attempts;
              if (attempts >= 10) {
                console.warn(`Status update ${update.id} failed 10 times. Storing in failure state:`, update);
                update.syncFailed = true;
              }
              await OfflineStorage.saveOfflineStatusUpdate(update);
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
      // Only flip to offline if OS/browser reports no internet
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        this.status = 'offline';
      }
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
    if (this.autoSyncDebounceTimer) clearTimeout(this.autoSyncDebounceTimer);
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
