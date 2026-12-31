import { NetworkStatus, SyncResult, OfflineOrder, OfflineStatusUpdate, OfflineMutation } from './types';
import { OfflineStorage } from './offlineStorage';
import { withDbTimeout, assertDbPersisted } from './dbAck';
import { boundedFifoBatch, canRetrySync, SYNC_MAX_RETRIES } from './syncPolicy';
import {
  acknowledgeElectronSqliteSync,
  getElectronSqlitePendingSync,
  retryElectronSqliteSync,
  isElectronDesktop,
  syncElectronSqliteOutboxServer,
  getElectronSqlitePendingServerSync,
  acknowledgeElectronSqliteServerSync,
  retryElectronSqliteServerSync,
} from '@/lib/electronSqlite';

// Lazy-load server actions for browser-only context to avoid React #441 in Electron
let lazyServerActions: Promise<typeof import('@/app/actions')> | null = null;
async function getServerActions() {
  if (lazyServerActions) return lazyServerActions;
  lazyServerActions = import('@/app/actions');
  return lazyServerActions;
}

// Helper to get outlet ID (works in both browser and Electron)
async function getOutletIdForSync(): Promise<string> {
  try {
    const actions = await getServerActions();
    if (actions?.getOutletId) {
      const id = await actions.getOutletId();
      if (id) return id;
    }
  } catch {}
  return process.env.NEXT_PUBLIC_RESTAURANT_ID || 'Chennai-Thalappakattu';
}

export { withDbTimeout, assertDbPersisted };

export interface OfflineSyncState {
  status: NetworkStatus;
  dbConnected: boolean;
  pendingCount: number;
  lastSyncTime: number | null;
  lastError: string | null;
}

type SyncListener = (state: OfflineSyncState) => void;

class OfflineSyncEngine {
  private status: NetworkStatus = 'online';
  private dbConnected = true;
  private pendingCount = 0;
  private lastSyncTime: number | null = null;
  private lastError: string | null = null;
  private listeners: Set<SyncListener> = new Set();
  private isSyncing = false;
  private heartbeatTimer: any = null;
  private recoveryTimer: any = null;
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
                if (count > 0 && this.status === 'online' && this.dbConnected && !this.isSyncing) {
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
      this.checkHeartbeat(true).then((ok) => {
        if (ok && this.dbConnected) {
          this.scheduleAutoSync(300);
        }
      });
    });

    window.addEventListener('offline', () => {
      this.consecutiveFailures = Math.max(this.consecutiveFailures, 2);
      this.status = 'offline';
      this.dbConnected = false;
      this.notify();
    });

    // Heartbeat check every 25 seconds (or faster 10s recovery timer when DB down / pending queue > 0)
    this.heartbeatTimer = setInterval(() => {
      this.checkHeartbeat();
    }, 25000);

    this.recoveryTimer = setInterval(() => {
      if ((this.pendingCount > 0 || !this.dbConnected) && navigator.onLine && !this.isSyncing) {
        this.checkHeartbeat(false);
      }
    }, 10000);
  }

  /**
   * Explicitly marks database state as degraded/disconnected when a server write fails.
   */
  reportDbFailure(reason?: string) {
    this.dbConnected = false;
    this.lastError = reason || 'Database temporarily unreachable. Transactions queued locally.';
    this.notify();
  }

  /**
   * Resilient connection & database health probe to verify both network and DB reachability.
   */
  async checkHeartbeat(force = false): Promise<boolean> {
    if (typeof window === 'undefined') return false;

    if (!navigator.onLine) {
      this.consecutiveFailures = Math.max(this.consecutiveFailures, 2);
      this.dbConnected = false;
      if (this.status !== 'offline') {
        this.status = 'offline';
      }
      this.notify();
      return false;
    }

    const probe = async (timeoutMs: number): Promise<{ networkOk: boolean; dbOk: boolean }> => {
      try {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

        const res = await fetch(`/api/ping?_t=${Date.now()}`, {
          method: 'GET',
          headers: { 'Cache-Control': 'no-cache' },
          signal: controller.signal,
        });

        clearTimeout(timeoutId);
        if (!res.ok && res.status >= 400) {
          return { networkOk: false, dbOk: false };
        }
        try {
          const data = await res.json();
          return {
            networkOk: true,
            dbOk: data?.dbConnected !== false,
          };
        } catch {
          return { networkOk: true, dbOk: true };
        }
      } catch {
        return { networkOk: false, dbOk: false };
      }
    };

    let result = await probe(5000);

    if (!result.networkOk && navigator.onLine) {
      await new Promise((r) => setTimeout(r, 1000));
      result = await probe(6000);
    }

    const prevStatus = this.status;
    const prevDb = this.dbConnected;

    if (result.networkOk) {
      this.consecutiveFailures = 0;
      this.status = 'online';
      this.dbConnected = result.dbOk;

      if (result.dbOk) {
        if (!prevDb || prevStatus !== 'online') {
          this.lastError = null;
          this.notify();
          if (this.pendingCount > 0 && !this.isSyncing) {
            this.scheduleAutoSync(250);
          }
        } else if (this.pendingCount > 0 && !this.isSyncing) {
          this.scheduleAutoSync();
        }
      } else {
        this.lastError = 'Database temporarily unreachable. Transactions are safely queued locally.';
        this.notify();
      }
      return true;
    } else {
      this.consecutiveFailures += 1;
      this.dbConnected = false;
      if (this.consecutiveFailures >= 2 || force) {
        this.status = 'offline';
      }
      this.notify();
      return false;
    }
  }

  /**
   * Recalculate total unsynced items across orders, status mutations, and state mutations.
   */
  async refreshPendingCount(): Promise<number> {
    try {
      const [orders, statusUpdates, mutations, sqlitePending, sqliteServerPending] = await Promise.all([
        OfflineStorage.getOfflineOrdersQueue(),
        OfflineStorage.getOfflineStatusQueue(),
        OfflineStorage.getOfflineMutationsQueue(),
        getElectronSqlitePendingSync(20),
        getElectronSqlitePendingServerSync(20),
      ]);
      this.pendingCount = orders.length + statusUpdates.length + mutations.length + sqlitePending.length + sqliteServerPending.length;
      this.notify();
      return this.pendingCount;
    } catch {
      return this.pendingCount;
    }
  }

  /**
   * Schedules a debounced auto-sync attempt when back online and DB is connected.
   * In Electron mode, also triggers sync if SQLite has pending outbox events regardless of MongoDB connectivity.
   */
  private async scheduleAutoSync(delayMs = 600) {
    if (this.autoSyncDebounceTimer) {
      clearTimeout(this.autoSyncDebounceTimer);
    }
    this.autoSyncDebounceTimer = setTimeout(async () => {
      const isElectron = isElectronDesktop();
      let hasSqlitePending = false;

      if (isElectron) {
        try {
          const [sqlitePending, sqliteServerPending] = await Promise.all([
            getElectronSqlitePendingSync(20),
            getElectronSqlitePendingServerSync(20),
          ]);
          hasSqlitePending = sqlitePending.length > 0 || sqliteServerPending.length > 0;
        } catch {}
      }

      // In Electron mode, sync if either MongoDB is connected OR SQLite has pending outbox
      // In browser mode, only sync if MongoDB is connected
      const shouldSync = isElectron
        ? (this.status === 'online' && (this.dbConnected || hasSqlitePending) && !this.isSyncing)
        : (this.status === 'online' && this.dbConnected && !this.isSyncing);

      if (shouldSync) {
        this.triggerSync();
      }
    }, delayMs);
  }

  /**
   * Broadcast queue change to other open browser tabs and trigger auto-sync if DB is healthy.
   */
  broadcastQueueChange() {
    this.refreshPendingCount().then((count) => {
      const isElectron = isElectronDesktop();
      if (isElectron) {
        // In Electron mode, also check SQLite pending
        getElectronSqlitePendingSync(20).then(sqlitePending => {
          const hasSqlitePending = sqlitePending.length > 0;
          if ((count > 0 || hasSqlitePending) && this.status === 'online' && !this.isSyncing) {
            this.scheduleAutoSync();
          }
        }).catch(() => {
          if (count > 0 && this.status === 'online' && this.dbConnected && !this.isSyncing) {
            this.scheduleAutoSync();
          }
        });
      } else {
        if (count > 0 && this.status === 'online' && this.dbConnected && !this.isSyncing) {
          this.scheduleAutoSync();
        }
      }
    });

    try {
      this.channel?.postMessage({ type: 'QUEUE_CHANGED', timestamp: Date.now() });
    } catch {
      // ignore
    }
  }

  /**
   * Trigger FIFO auto-sync reconciliation workflow.
   * Only removes items from local queue after explicit server dbPersisted confirmation.
   */
  async triggerSync(): Promise<SyncResult> {
    if (this.isSyncing) {
      return {
        success: false,
        syncedOrdersCount: 0,
        syncedStatusCount: 0,
        syncedMutationsCount: 0,
        dbConnected: this.dbConnected,
        errors: ['Sync already in progress'],
      };
    }

    const currentCount = await this.refreshPendingCount();
    const isElectron = isElectronDesktop();

    // In Electron mode, also check SQLite pending outbox
    let sqlitePendingCount = 0;
    if (isElectron) {
      try {
        const sqlitePending = await getElectronSqlitePendingSync(20);
        sqlitePendingCount = sqlitePending.length;
      } catch {}
    }

    const totalPending = currentCount + sqlitePendingCount;

    if (totalPending === 0) {
      this.status = navigator.onLine ? 'online' : 'offline';
      this.notify();
      return {
        success: true,
        syncedOrdersCount: 0,
        syncedStatusCount: 0,
        syncedMutationsCount: 0,
        dbConnected: this.dbConnected,
        errors: [],
      };
    }

    // Probe DB health before attempting batch replay so outages don't burn syncAttempts
    const reachable = await this.checkHeartbeat(true);

    // In Electron mode, allow sync to proceed if SQLite has pending events even if MongoDB is down
    // This ensures local SQLite outbox events get synced when MongoDB becomes available
    const canSync = isElectron
      ? (reachable || sqlitePendingCount > 0)  // Allow if MongoDB reachable OR SQLite has pending
      : reachable;  // Browser mode requires MongoDB connectivity

    if (!canSync) {
      return {
        success: false,
        syncedOrdersCount: 0,
        syncedStatusCount: 0,
        syncedMutationsCount: 0,
        dbConnected: this.dbConnected,
        errors: ['Database unavailable — items preserved safely in local queue'],
      };
    }

    this.isSyncing = true;
    this.status = 'syncing';
    this.notify();

    let syncedOrdersCount = 0;
    let syncedStatusCount = 0;
    let syncedMutationsCount = 0;
    const errors: string[] = [];

    try {
      // Get outlet ID for sync operations
      const currentOutletId = await getOutletIdForSync();

      // 1. Reconcile Electron SQLite's durable local outbox (sync_outbox table).
      // This outbox is durable in SQLite and created in the same transaction as the order itself.
      const sqlitePending = await getElectronSqlitePendingSync(20);
      if (sqlitePending.length > 0) {
        for (const event of sqlitePending) {
          const rawPayload = event.payload as {
            orderId?: string;
            id?: string;
            idempotencyKey?: string;
            paymentMode?: string;
            splitPayment?: any;
            status?: string;
            reason?: string;
            updatedAt?: number;
            updatedData?: {
              items?: any[];
              subtotal?: number;
              discountAmount?: number;
              taxAmount?: number;
              packingCharge?: number;
              roundOff?: number;
              totalAmount?: number;
              status?: string;
            };
            operation?: string;
            entity_type?: string;
            settledAt?: number;
            invoiceNo?: string;
            [key: string]: unknown;
          };
          if (!rawPayload || event.entity_type !== 'order') continue;

          // Read operation from event level (the operation column in sync_outbox table),
        // not from the payload JSON. Fall back to rawPayload.operation for backward compat.
          const operation = (event as any).operation || rawPayload.operation || 'upsert';

          // Route operations differently based on type:
          // - 'status_update': Has no items, route to syncOfflineStatusUpdates
          // - 'upsert'/'settle'/'update'/'cancel': Route to syncOfflineOrders
          if (operation === 'status_update') {
            // Route status_update operations via the server API endpoint
            // (called through IPC from main process - avoids React #441 in Electron renderer)
            const statusEvent = {
              event_id: String(event.event_id),
              operation: 'status_update' as const,
              entity_id: String(event.entity_id || ''),
              payload: {
                orderId: rawPayload.orderId || rawPayload.id,
                status: rawPayload.status,
                reason: rawPayload.reason,
                updatedAt: rawPayload.updatedAt,
              },
              retry_count: event.retry_count,
              last_error: event.last_error,
              created_at: event.created_at,
            };

            try {
              const syncResponse = await withDbTimeout(
                syncElectronSqliteOutboxServer([statusEvent], currentOutletId),
                20000,
              );
              if (syncResponse?.success && syncResponse?.dbPersisted === true) {
                // syncedIds contains the event_ids that were processed successfully
                const wasHandled = (syncResponse.syncedIds || []).includes(
                  String(event.event_id),
                );

                if (wasHandled) {
                  await acknowledgeElectronSqliteSync(
                    String(event.event_id),
                    String(statusEvent.payload.orderId || ''),
                  );
                  syncedStatusCount++;
                } else {
                  errors.push(
                    `SQLite outbox status_update event ${String(event.event_id)} was not acknowledged`,
                  );
                  await retryElectronSqliteSync(
                    String(event.event_id),
                    syncResponse.errors?.join(', ') || 'Server did not acknowledge SQLite outbox event',
                  );
                }
              } else {
                throw new Error(
                  (syncResponse as any)?.error || 'SQLite status_update sync lacked database confirmation',
                );
              }
            } catch (error) {
              errors.push(
                `SQLite outbox event ${String(event.event_id)} failed`,
              );
              await retryElectronSqliteSync(
                String(event.event_id),
                error instanceof Error ? error.message : 'SQLite outbox sync failed',
              );
            }
            continue; // Skip to next event - status_update handled above
          }

          // Transform upsert/settle/update/cancel operations for syncOfflineOrders
          // - 'upsert': Keep as-is (items at top level)
          // - 'settle'/'update'/'cancel': Transform payload to include items from updatedData
          //   and set appropriate status
          let normalizedPayload: any;
          if (operation === 'upsert') {
            normalizedPayload = rawPayload;
          } else if (
            operation === 'settle'
            || operation === 'update'
            || operation === 'cancel'
          ) {
            // Build normalized payload that syncOfflineOrders can process
            // - For settle: set status to 'Completed', move items from updatedData.items to top-level
            // - For update: keep status, move items from updatedData.items to top-level
            // - For cancel: set status to 'Cancelled', move items from updatedData.items to top-level
            const items = Array.isArray(rawPayload.updatedData?.items)
              ? rawPayload.updatedData.items.slice(0, 100)
              : [];

            const status = operation === 'cancel' ? 'Cancelled'
              : operation === 'update' ? (rawPayload.updatedData?.status || 'Preparing') : 'Completed';

            normalizedPayload = {
              ...rawPayload,
              items,
              status,
              // Remove operation-specific fields that syncOfflineOrders doesn't need
              operation: undefined,
              ...(operation !== 'update' && { paymentMode: rawPayload.paymentMode }),
              ...(operation !== 'update' && { splitPayment: rawPayload.splitPayment }),
            };
          } else {
            // Unknown operation type, skip
            continue;
          }

          try {
            // Route upsert/settle/update/cancel operations via the server API endpoint
            // (called through IPC from main process - avoids React #441 in Electron renderer)
            const upsertEvent = {
              event_id: String(event.event_id),
              operation: String(operation) as 'upsert' | 'settle' | 'update' | 'cancel',
              entity_id: String(event.entity_id || ''),
              payload: normalizedPayload,
              retry_count: event.retry_count,
              last_error: event.last_error,
              created_at: event.created_at,
            };

            const syncResponse = await withDbTimeout(
              syncElectronSqliteOutboxServer([upsertEvent], currentOutletId),
              20000,
            );
            if (syncResponse?.success && syncResponse?.dbPersisted === true) {
              const wasHandled = (syncResponse.syncedIds || []).includes(
                String(event.event_id),
              );

              if (wasHandled) {
                await acknowledgeElectronSqliteSync(
                  String(event.event_id),
                  String(rawPayload.idempotencyKey || rawPayload.id || ''),
                );
                if (operation === 'upsert') {
                  syncedOrdersCount++;
                } else {
                  syncedStatusCount++;
                }
              } else {
                errors.push(
                  `SQLite outbox event ${String(event.event_id)} was not acknowledged`,
                );
                await retryElectronSqliteSync(
                  String(event.event_id),
                  syncResponse.errors?.join(', ') || 'Server did not acknowledge SQLite outbox event',
                );
              }
            } else {
              throw new Error(
                (syncResponse as any)?.error || 'SQLite outbox sync lacked database confirmation',
              );
            }
          } catch (error) {
            errors.push(
              `SQLite outbox event ${String(event.event_id)} failed`,
            );
            await retryElectronSqliteSync(
              String(event.event_id),
              error instanceof Error ? error.message : 'SQLite outbox sync failed',
            );
          }
        }
      }

      // 1.5. Reconcile SQLite sync_outbox_server events (Migration v2 for server-initiated changes)
      // These events come from server-side operations that need local reconciliation
      const sqliteServerPending = await getElectronSqlitePendingServerSync(50);
      if (sqliteServerPending.length > 0) {
        for (const event of sqliteServerPending) {
          const rawPayload = event.payload as any;
          if (!rawPayload) continue;

          const entityType = event.entity_type || 'order';

          // Only process order-related server sync events
          if (entityType !== 'order') continue;

          const eventId = String(event.event_id);
          const entityId = String(event.entity_id || '');

          try {
            // Sync server-initiated events via the server API endpoint
            const operation = (event.operation || 'upsert') as 'upsert' | 'settle' | 'update' | 'cancel';
            const syncResponse = await withDbTimeout(
              syncElectronSqliteOutboxServer([{
                event_id: eventId,
                operation: operation,
                entity_id: entityId,
                payload: rawPayload,
                retry_count: event.retry_count,
                last_error: event.last_error,
                created_at: event.created_at,
              }], currentOutletId),
              20000,
            );

            if (syncResponse?.success && syncResponse?.dbPersisted === true) {
              const wasHandled = (syncResponse.syncedIds || []).includes(eventId);

              if (wasHandled) {
                await acknowledgeElectronSqliteServerSync(eventId);
                syncedOrdersCount++;
              } else {
                errors.push(
                  `SQLite outbox_server event ${eventId} was not acknowledged`,
                );
                await retryElectronSqliteServerSync(
                  eventId,
                  syncResponse.errors?.join(', ') || 'Server did not acknowledge SQLite outbox_server event',
                );
              }
            } else {
              throw new Error(
                (syncResponse as any)?.error || 'SQLite outbox_server sync lacked database confirmation',
              );
            }
          } catch (error) {
            errors.push(
              `SQLite outbox_server event ${eventId} failed`,
            );
            await retryElectronSqliteServerSync(
              eventId,
              error instanceof Error ? error.message : 'SQLite outbox_server sync failed',
            );
          }
        }
      }

      // 2. Reconcile Queued New/Offline Orders FIRST (browser-only QR ordering)
      // Skip in Electron where SQLite is authoritative; these queues are for browser offline mode only
      if (!isElectronDesktop()) {
        const { syncOfflineOrders } = await getServerActions();
        const pendingOrders = boundedFifoBatch(
          await OfflineStorage.getOfflineOrdersQueue(),
        );
        if (pendingOrders.length > 0) {
          const syncResponse = await withDbTimeout(syncOfflineOrders(pendingOrders), 20000);
          if (syncResponse?.success && syncResponse?.dbPersisted === true) {
            const successfullyHandled = new Set([
              ...(syncResponse.syncedIds || []),
              ...(syncResponse.alreadyExistsIds || []),
            ]);

            for (const order of pendingOrders) {
              if (successfullyHandled.has(order.id) || successfullyHandled.has(order.idempotencyKey)) {
                await OfflineStorage.removeOfflineOrder(order.id);
                syncedOrdersCount++;
              } else {
                order.syncAttempts = (order.syncAttempts || 0) + 1;
                if (!canRetrySync(order.syncAttempts) || order.syncAttempts >= SYNC_MAX_RETRIES) {
                  order.syncFailed = true;
                  order.lastSyncError = syncResponse.errors?.join(', ') || 'Sync validation error';
                }
                await OfflineStorage.saveOfflineOrder(order);
              }
            }

            if (syncResponse.errors && syncResponse.errors.length > 0) {
              errors.push(...syncResponse.errors);
            }
          } else {
            throw new Error((syncResponse as any)?.error || 'Order batch sync did not receive database confirmation');
          }
        }
      }

      // 3. Reconcile Queued Status Updates (browser-only QR ordering)
      // Skip in Electron where SQLite is authoritative; these queues are for browser offline mode only
      if (!isElectronDesktop()) {
        const { syncOfflineStatusUpdates } = await getServerActions();
        const pendingStatus = boundedFifoBatch(
          await OfflineStorage.getOfflineStatusQueue(),
        );
        if (pendingStatus.length > 0) {
          const statusResponse = await withDbTimeout(syncOfflineStatusUpdates(pendingStatus), 20000);
          if (statusResponse?.success && statusResponse?.dbPersisted === true) {
            const handledStatusIds = new Set(statusResponse.syncedIds || []);
            for (const update of pendingStatus) {
              if (handledStatusIds.has(update.id)) {
                await OfflineStorage.removeOfflineStatusUpdate(update.id);
                syncedStatusCount++;
              } else {
                update.syncAttempts = (update.syncAttempts || 0) + 1;
                if (!canRetrySync(update.syncAttempts)) {
                  update.syncFailed = true;
                }
                await OfflineStorage.saveOfflineStatusUpdate(update);
              }
            }
          } else {
            throw new Error('Status update batch sync did not receive database confirmation');
          }
        }
      }

      // 4. Reconcile Queued State Mutations (settlements, add-ons, cancellations, transfers, renames)
      // Skip in Electron where SQLite is authoritative; these queues are for browser offline mode only
      if (!isElectronDesktop()) {
        const { syncOfflineMutations } = await getServerActions();
        const pendingMutations = boundedFifoBatch(
          await OfflineStorage.getOfflineMutationsQueue(),
        );
        if (pendingMutations.length > 0) {
          const mutResponse = await withDbTimeout(syncOfflineMutations(pendingMutations), 20000);
          if (mutResponse?.success && mutResponse?.dbPersisted === true) {
            const handledMutIds = new Set(mutResponse.syncedIds || []);
            for (const mut of pendingMutations) {
              if (handledMutIds.has(mut.id)) {
                await OfflineStorage.removeOfflineMutation(mut.id);
                syncedMutationsCount++;
              } else {
                mut.syncAttempts = (mut.syncAttempts || 0) + 1;
                if (!canRetrySync(mut.syncAttempts)) {
                  mut.syncFailed = true;
                  mut.lastSyncError = mutResponse.errors?.join(', ') || 'Mutation replay error';
                }
                await OfflineStorage.saveOfflineMutation(mut);
              }
            }
            if (mutResponse.errors && mutResponse.errors.length > 0) {
              errors.push(...mutResponse.errors);
            }
          } else {
            throw new Error('Mutation batch sync did not receive database confirmation');
          }
        }
      }

      this.lastSyncTime = Date.now();
      this.lastError = errors.length > 0 ? errors.join(', ') : null;
      this.dbConnected = true;
      this.status = 'online';
    } catch (err: any) {
      console.warn('Database/Network sync attempt failed, items safely preserved locally:', err);
      const errMsg = err?.message || 'Database sync error';
      this.lastError = errMsg;
      if (
        errMsg.includes('[MongoDB]') ||
        errMsg.toLowerCase().includes('database') ||
        errMsg.toLowerCase().includes('timeout')
      ) {
        this.dbConnected = false;
      }
      this.status = typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'online';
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
      success: errors.length === 0 && this.dbConnected,
      syncedOrdersCount,
      syncedStatusCount,
      syncedMutationsCount,
      dbConnected: this.dbConnected,
      errors,
    };
  }

  getState(): OfflineSyncState {
    return {
      status: this.status,
      dbConnected: this.dbConnected,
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
    if (this.recoveryTimer) clearInterval(this.recoveryTimer);
    if (this.autoSyncDebounceTimer) clearTimeout(this.autoSyncDebounceTimer);
    if (this.channel) this.channel.close();
  }
}

// Global singleton instance for the client application
export const offlineSyncEngine = new OfflineSyncEngine();

/**
 * Merges server orders with pending offline orders and mutations.
 * CRITICAL: Does NOT restore settled/cancelled orders to active views.
 * SQLite is the authoritative source for Electron; offline queues are for browser QR ordering only.
 * The function actively filters out settled/cancelled orders to prevent them from reappearing.
 */
export async function mergeWithOfflineOrders(serverOrders: any[]): Promise<any[]> {
  try {
    const isElectron = isElectronDesktop();

    // For Electron, SQLite is the primary source for order data
    // But we still need to merge IndexedDB-queued status/mutation updates that haven't synced to SQLite yet
    if (isElectron) {
      const [statusQueue, mutationQueue] = await Promise.all([
        OfflineStorage.getOfflineStatusQueue(),
        OfflineStorage.getOfflineMutationsQueue(),
      ]);

      if ((statusQueue?.length || 0) === 0 && (mutationQueue?.length || 0) === 0) {
        // No pending local mutations - return server orders as-is
        return serverOrders || [];
      }

      // There are pending local mutations - merge them with server orders
      // This handles the case where status updates were queued in IndexedDB before SQLite was updated
    }

    const [offlineQueue, statusQueue, mutationQueue, sqlitePending] = await Promise.all([
      OfflineStorage.getOfflineOrdersQueue(),
      OfflineStorage.getOfflineStatusQueue(),
      OfflineStorage.getOfflineMutationsQueue(),
      getElectronSqlitePendingSync(100),
    ]);

    const mergedMap = new Map<string, any>();
    const list: any[] = [];

    for (const o of serverOrders || []) {
      if (!o?.id) continue;
      const copy = { ...o };
      mergedMap.set(String(copy.id).toUpperCase(), copy);
      list.push(copy);
    }

    // Electron SQLite is the primary local source. Merge its durable pending orders
    // until the Mongo acknowledgement removes the outbox event.
    for (const event of sqlitePending || []) {
      const off = (event as { payload?: any }).payload;
      if (!off?.id) continue;
      const key = String(off.id).toUpperCase();
      const existing = mergedMap.get(key);
      if (existing) {
        Object.assign(existing, off, { isOffline: true, synced: false });
      } else {
        const copy = { ...off, isOffline: true, synced: false };
        mergedMap.set(key, copy);
        list.unshift(copy);
      }
    }

    // 1. Prepend/overlay unsynced offline orders (only active/unsettled)
    if (offlineQueue && offlineQueue.length > 0) {
      for (let i = offlineQueue.length - 1; i >= 0; i--) {
        const off = offlineQueue[i];
        // Skip settled/cancelled orders from offline queue
        if (off.isSettled || off.status === 'Cancelled' || off.status === 'Completed') continue;
        const key = String(off.id || '').toUpperCase();
        if (!key) continue;
        const existing = mergedMap.get(key);
        if (existing) {
          Object.assign(existing, off);
        } else {
          const copy = { ...off };
          mergedMap.set(key, copy);
          list.unshift(copy);
        }
      }
    }

    const findInList = (targetId: string) => {
      const cid = String(targetId || '').trim().toUpperCase();
      return (
        mergedMap.get(cid) ||
        mergedMap.get(`ORD-${cid}`) ||
        list.find((o) => String(o?.id || '').toUpperCase().replace(/^ORD-/, '') === cid.replace(/^ORD-/, ''))
      );
    };

    // 2. Apply pending status updates (only if not already settled)
    for (const upd of statusQueue || []) {
      const match = findInList(upd.orderId);
      if (match && !match.isSettled) {
        const curTs = Number(match.updatedAt || match.createdAt || 0);
        if (!upd.timestamp || upd.timestamp >= curTs) {
          match.status = upd.status;
          match.updatedAt = upd.timestamp;
          if (upd.status === 'Cancelled') {
            match.isSettled = true;
            match.cancelledAt = upd.timestamp;
            match.cancelReason = upd.reason || 'Cancelled by staff';
          }
        }
      }
    }

    // 3. Apply pending state mutations (only if not already settled)
    for (const mut of mutationQueue || []) {
      const p = mut.payload || {};
      if (mut.type === 'settle_order') {
        const match = findInList(p.orderId);
        if (match && !match.isSettled) {
          if (p.updatedData) Object.assign(match, p.updatedData);
          match.isSettled = true;
          match.status = 'Completed';
          match.paymentMode = p.paymentMode || match.paymentMode;
          if (p.splitPayment) match.splitPayment = p.splitPayment;
          match.settledAt = mut.timestamp;
          match.updatedAt = mut.timestamp;
        }
      } else if (mut.type === 'settle_multiple') {
        const targetSet = new Set((p.orderIds || []).map((id: string) => String(id).toUpperCase().replace(/^ORD-/, '')));
        for (const o of list) {
          if (targetSet.has(String(o.id || '').toUpperCase().replace(/^ORD-/, '')) && !o.isSettled) {
            o.isSettled = true;
            o.status = 'Completed';
            o.paymentMode = p.paymentMode || 'Cash';
            if (p.splitPayment) o.splitPayment = p.splitPayment;
            o.settledAt = mut.timestamp;
            o.updatedAt = mut.timestamp;
          }
        }
      } else if (mut.type === 'update_running') {
        const match = findInList(p.orderId);
        if (match && !match.isSettled && p.updatedData) {
          Object.assign(match, p.updatedData);
          match.updatedAt = mut.timestamp;
          if (match.status !== 'Ready') match.status = 'Preparing';
        }
      } else if (mut.type === 'status_update') {
        const match = findInList(p.orderId);
        if (match && !match.isSettled) {
          match.status = p.status;
          match.updatedAt = mut.timestamp;
          if (String(p.status).toLowerCase() === 'cancelled') {
            match.isSettled = true;
            match.cancelledAt = mut.timestamp;
            match.cancelReason = p.reason || 'Cancelled by staff';
          }
        }
      } else if (mut.type === 'transfer_table') {
        const match = findInList(p.orderId);
        if (match && p.targetTable) {
          match.tableNumber = p.targetTable;
          match.updatedAt = mut.timestamp;
        }
      } else if (mut.type === 'rename_client') {
        const match = findInList(p.orderId);
        if (match) {
          match.customerName = p.customerName || match.customerName;
          if (p.customerPhone !== undefined) match.customerPhone = p.customerPhone;
          if (p.waiterName !== undefined) match.waiterName = p.waiterName;
          match.updatedAt = mut.timestamp;
        }
      }
    }

    // Filter out settled/cancelled orders from active list
    const activeList = list.filter(o => !o.isSettled && o.status !== 'Cancelled' && o.status !== 'Completed');

    return activeList;
  } catch {
    return serverOrders || [];
  }
}
