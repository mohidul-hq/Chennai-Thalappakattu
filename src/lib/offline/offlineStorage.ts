import {
  OfflineOrder,
  OfflineStatusUpdate,
  OfflineMutation,
  OfflineMutationType,
  CustomerPendingOrder,
} from './types';

const DB_NAME = 'hotel_pos_offline_db';
const DB_VERSION = 2;
const STORE_ORDERS = 'offline_orders';
const STORE_STATUS_UPDATES = 'offline_status_updates';
const STORE_MUTATIONS = 'offline_mutations';
const STORE_CUSTOMER_ORDERS = 'customer_pending_orders';
const STORE_CACHE = 'offline_cache';

const LS_TERMINAL_KEY = 'hotel_pos_terminal_id';
const LS_FALLBACK_ORDERS_KEY = 'hotel_pos_offline_orders_fallback';
const LS_FALLBACK_STATUS_KEY = 'hotel_pos_offline_status_fallback';
const LS_FALLBACK_MUTATIONS_KEY = 'hotel_pos_offline_mutations_fallback';
const LS_FALLBACK_CUSTOMER_KEY = 'hotel_pos_customer_pending_fallback';
const LS_INVOICE_SEQ_KEY = 'hotel_pos_offline_invoice_seq';

// Check if running in Electron (desktop POS) - use SQLite instead of IndexedDB for financial transactions
function isElectronEnvironment(): boolean {
  if (typeof window === 'undefined') return false;
  return Boolean(window.electronAPI?.isElectron);
}


/**
 * Open or upgrade the client-side IndexedDB database.
 */
function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof window === 'undefined' || !window.indexedDB) {
      reject(new Error('IndexedDB not supported'));
      return;
    }

    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = (event: IDBVersionChangeEvent) => {
      const db = (event.target as IDBOpenDBRequest).result;
      if (!db.objectStoreNames.contains(STORE_ORDERS)) {
        db.createObjectStore(STORE_ORDERS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_STATUS_UPDATES)) {
        db.createObjectStore(STORE_STATUS_UPDATES, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_MUTATIONS)) {
        db.createObjectStore(STORE_MUTATIONS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_CUSTOMER_ORDERS)) {
        db.createObjectStore(STORE_CUSTOMER_ORDERS, { keyPath: 'idempotencyKey' });
      }
      if (!db.objectStoreNames.contains(STORE_CACHE)) {
        db.createObjectStore(STORE_CACHE, { keyPath: 'key' });
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('Failed to open IndexedDB'));
  });
}

export class OfflineStorage {
  /**
   * Retrieves or initializes a unique, durable Terminal ID for this device / browser.
   * e.g. TRM-A9B2
   */
  static getTerminalId(): string {
    if (typeof window === 'undefined') return 'TRM-SRV1';
    try {
      let termId = localStorage.getItem(LS_TERMINAL_KEY);
      if (!termId) {
        termId = `TRM-${Math.random().toString(36).substring(2, 6).toUpperCase()}`;
        localStorage.setItem(LS_TERMINAL_KEY, termId);
      }
      return termId;
    } catch {
      return 'TRM-LOC1';
    }
  }

  /**
   * Get all unsynced offline orders in chronological order (FIFO).
   * For Electron, returns empty - SQLite is the authoritative source.
   */
  static async getOfflineOrdersQueue(): Promise<OfflineOrder[]> {
    // For Electron desktop POS, SQLite is the primary source - return empty
    if (typeof window !== 'undefined' && isElectronEnvironment()) {
      return [];
    }
    try {
      const db = await openDatabase();
      return new Promise((resolve) => {
        const tx = db.transaction(STORE_ORDERS, 'readonly');
        const store = tx.objectStore(STORE_ORDERS);
        const req = store.getAll();
        req.onsuccess = () => {
          const list = (req.result || []) as OfflineOrder[];
          list.sort((a, b) => a.createdAt - b.createdAt);
          resolve(list);
        };
        req.onerror = () => {
          resolve(OfflineStorage.getFallbackOrders());
        };
      });
    } catch {
      return OfflineStorage.getFallbackOrders();
    }
  }

  /**
   * Save a newly created offline order into the persistent queue.
   * SKIPS IndexedDB and LocalStorage for Electron desktop POS - SQLite is the primary database.
   * LocalStorage fallback is only for browser-based QR ordering.
   */
  static async saveOfflineOrder(order: OfflineOrder): Promise<void> {
    // Skip ALL persistent storage for Electron desktop POS - SQLite is the primary database
    if (isElectronEnvironment()) {
      return;
    }

    // 1. Update LocalStorage fallback for immediate redundancy (browser only)
    try {
      const existing = OfflineStorage.getFallbackOrders();
      const filtered = existing.filter(o => o.id !== order.id);
      filtered.push(order);
      localStorage.setItem(LS_FALLBACK_ORDERS_KEY, JSON.stringify(filtered));
    } catch {
      // ignore
    }

    // 2. Persist to IndexedDB (browser only)
    try {
      const db = await openDatabase();
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_ORDERS, 'readwrite');
        const store = tx.objectStore(STORE_ORDERS);
        const req = store.put(order);
        req.onsuccess = () => resolve();
        req.onerror = () => reject(req.error);
      });
    } catch (e) {
      console.warn('IndexedDB write failed, falling back to LocalStorage:', e);
    }
  }

  /**
   * Remove an order from the offline queue once acknowledged by server.
   * SKIPS IndexedDB and LocalStorage for Electron desktop POS - SQLite is authoritative.
   */
  static async removeOfflineOrder(orderId: string): Promise<void> {
    // Remove from fallback (browser only - Electron uses SQLite)
    if (!isElectronEnvironment()) {
      try {
        const existing = OfflineStorage.getFallbackOrders();
        const filtered = existing.filter(o => o.id !== orderId);
        localStorage.setItem(LS_FALLBACK_ORDERS_KEY, JSON.stringify(filtered));
      } catch {
        // ignore
      }
    }

    // Remove from IndexedDB (browser only - Electron uses SQLite)
    if (typeof window !== 'undefined' && !isElectronEnvironment()) {
      try {
        const db = await openDatabase();
        await new Promise<void>((resolve, reject) => {
          const tx = db.transaction(STORE_ORDERS, 'readwrite');
          const store = tx.objectStore(STORE_ORDERS);
          const req = store.delete(orderId);
          req.onsuccess = () => resolve();
          req.onerror = () => reject(req.error);
        });
      } catch (e) {
        console.warn('IndexedDB delete failed:', e);
      }
    }
  }

  /**
   * Get all queued status updates.
   */
  static async getOfflineStatusQueue(): Promise<OfflineStatusUpdate[]> {
    try {
      const db = await openDatabase();
      return new Promise((resolve) => {
        const tx = db.transaction(STORE_STATUS_UPDATES, 'readonly');
        const store = tx.objectStore(STORE_STATUS_UPDATES);
        const req = store.getAll();
        req.onsuccess = () => {
          const list = (req.result || []) as OfflineStatusUpdate[];
          list.sort((a, b) => a.timestamp - b.timestamp);
          resolve(list);
        };
        req.onerror = () => {
          resolve(OfflineStorage.getFallbackStatusUpdates());
        };
      });
    } catch {
      return OfflineStorage.getFallbackStatusUpdates();
    }
  }

  /**
   * Save or update a status mutation in persistent queue.
   */
  static async saveOfflineStatusUpdate(update: OfflineStatusUpdate): Promise<void> {
    try {
      const existing = OfflineStorage.getFallbackStatusUpdates();
      const filtered = existing.filter(u => u.id !== update.id);
      filtered.push(update);
      localStorage.setItem(LS_FALLBACK_STATUS_KEY, JSON.stringify(filtered));
    } catch {
      // ignore
    }

    try {
      const db = await openDatabase();
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_STATUS_UPDATES, 'readwrite');
        const store = tx.objectStore(STORE_STATUS_UPDATES);
        const req = store.put(update);
        req.onsuccess = () => resolve();
        req.onerror = () => reject(req.error);
      });
    } catch (e) {
      console.warn('IndexedDB status save failed:', e);
    }
  }

  /**
   * Queue a status mutation made while offline.
   */
  static async queueOfflineStatusUpdate(orderId: string, status: string, reason?: string): Promise<void> {
    const update: OfflineStatusUpdate = {
      id: `STAT-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      orderId,
      status,
      reason,
      timestamp: Date.now(),
      syncAttempts: 0,
    };
    await OfflineStorage.saveOfflineStatusUpdate(update);
  }

  /**
   * Remove a status update once synced.
   */
  static async removeOfflineStatusUpdate(id: string): Promise<void> {
    try {
      const existing = OfflineStorage.getFallbackStatusUpdates();
      const filtered = existing.filter(u => u.id !== id);
      localStorage.setItem(LS_FALLBACK_STATUS_KEY, JSON.stringify(filtered));
    } catch {
      // ignore
    }

    try {
      const db = await openDatabase();
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_STATUS_UPDATES, 'readwrite');
        const store = tx.objectStore(STORE_STATUS_UPDATES);
        const req = store.delete(id);
        req.onsuccess = () => resolve();
        req.onerror = () => reject(req.error);
      });
    } catch (e) {
      console.warn('IndexedDB status delete failed:', e);
    }
  }

  /**
   * Get all queued state mutations in chronological FIFO order.
   */
  static async getOfflineMutationsQueue(): Promise<OfflineMutation[]> {
    try {
      const db = await openDatabase();
      return new Promise((resolve) => {
        const tx = db.transaction(STORE_MUTATIONS, 'readonly');
        const store = tx.objectStore(STORE_MUTATIONS);
        const req = store.getAll();
        req.onsuccess = () => {
          const list = (req.result || []) as OfflineMutation[];
          list.sort((a, b) => a.timestamp - b.timestamp);
          resolve(list);
        };
        req.onerror = () => {
          resolve(OfflineStorage.getFallbackMutations());
        };
      });
    } catch {
      return OfflineStorage.getFallbackMutations();
    }
  }

  static async saveOfflineMutation(mutation: OfflineMutation): Promise<void> {
    try {
      const existing = OfflineStorage.getFallbackMutations();
      const filtered = existing.filter((m) => m.id !== mutation.id);
      filtered.push(mutation);
      localStorage.setItem(LS_FALLBACK_MUTATIONS_KEY, JSON.stringify(filtered));
    } catch {
      // ignore
    }

    try {
      const db = await openDatabase();
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_MUTATIONS, 'readwrite');
        const store = tx.objectStore(STORE_MUTATIONS);
        const req = store.put(mutation);
        req.onsuccess = () => resolve();
        req.onerror = () => reject(req.error);
      });
    } catch (e) {
      console.warn('IndexedDB mutation save failed, preserved in localStorage fallback:', e);
    }
  }

  static async queueOfflineMutation(
    type: OfflineMutationType,
    payload: Record<string, any>,
    idempotencyKey?: string
  ): Promise<OfflineMutation> {
    const mut: OfflineMutation = {
      id: `MUT-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
      type,
      payload,
      timestamp: Date.now(),
      idempotencyKey: idempotencyKey || `mut-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
      syncAttempts: 0,
    };
    await OfflineStorage.saveOfflineMutation(mut);
    return mut;
  }

  static async removeOfflineMutation(id: string): Promise<void> {
    try {
      const existing = OfflineStorage.getFallbackMutations();
      const filtered = existing.filter((m) => m.id !== id);
      localStorage.setItem(LS_FALLBACK_MUTATIONS_KEY, JSON.stringify(filtered));
    } catch {
      // ignore
    }

    try {
      const db = await openDatabase();
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_MUTATIONS, 'readwrite');
        const store = tx.objectStore(STORE_MUTATIONS);
        const req = store.delete(id);
        req.onsuccess = () => resolve();
        req.onerror = () => reject(req.error);
      });
    } catch (e) {
      console.warn('IndexedDB mutation delete failed:', e);
    }
  }

  /**
   * Customer mobile pending orders queue (protects QR orders during DB outages).
   */
  static async getCustomerPendingOrders(): Promise<CustomerPendingOrder[]> {
    try {
      const db = await openDatabase();
      return new Promise((resolve) => {
        const tx = db.transaction(STORE_CUSTOMER_ORDERS, 'readonly');
        const store = tx.objectStore(STORE_CUSTOMER_ORDERS);
        const req = store.getAll();
        req.onsuccess = () => {
          const list = (req.result || []) as CustomerPendingOrder[];
          list.sort((a, b) => a.createdAt - b.createdAt);
          resolve(list);
        };
        req.onerror = () => {
          resolve(OfflineStorage.getFallbackCustomerOrders());
        };
      });
    } catch {
      return OfflineStorage.getFallbackCustomerOrders();
    }
  }

  static async saveCustomerPendingOrder(order: CustomerPendingOrder): Promise<void> {
    try {
      const existing = OfflineStorage.getFallbackCustomerOrders();
      const filtered = existing.filter((o) => o.idempotencyKey !== order.idempotencyKey);
      filtered.push(order);
      localStorage.setItem(LS_FALLBACK_CUSTOMER_KEY, JSON.stringify(filtered));
    } catch {
      // ignore
    }

    try {
      const db = await openDatabase();
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_CUSTOMER_ORDERS, 'readwrite');
        const store = tx.objectStore(STORE_CUSTOMER_ORDERS);
        const req = store.put(order);
        req.onsuccess = () => resolve();
        req.onerror = () => reject(req.error);
      });
    } catch (e) {
      console.warn('IndexedDB customer pending order save failed:', e);
    }
  }

  static async removeCustomerPendingOrder(idempotencyKey: string): Promise<void> {
    try {
      const existing = OfflineStorage.getFallbackCustomerOrders();
      const filtered = existing.filter((o) => o.idempotencyKey !== idempotencyKey);
      localStorage.setItem(LS_FALLBACK_CUSTOMER_KEY, JSON.stringify(filtered));
    } catch {
      // ignore
    }

    try {
      const db = await openDatabase();
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_CUSTOMER_ORDERS, 'readwrite');
        const store = tx.objectStore(STORE_CUSTOMER_ORDERS);
        const req = store.delete(idempotencyKey);
        req.onsuccess = () => resolve();
        req.onerror = () => reject(req.error);
      });
    } catch (e) {
      console.warn('IndexedDB customer pending order delete failed:', e);
    }
  }

  /**
   * Cache menu items and categories locally so POS can load completely offline.
   */
  static cacheMenuCatalog(categories: any[], items: any[]): void {
    if (typeof window === 'undefined') return;
    try {
      localStorage.setItem('hotel_pos_cached_categories', JSON.stringify(categories));
      localStorage.setItem('hotel_pos_cached_items', JSON.stringify(items));
      localStorage.setItem('hotel_pos_cached_catalog_time', Date.now().toString());
    } catch (e) {
      console.warn('Failed to cache menu catalog to localStorage:', e);
    }
  }

  /**
   * Retrieve cached menu items and categories.
   */
  static getCachedMenuCatalog(): { categories: any[]; items: any[] } {
    if (typeof window === 'undefined') return { categories: [], items: [] };
    try {
      const rawCats = localStorage.getItem('hotel_pos_cached_categories');
      const rawItems = localStorage.getItem('hotel_pos_cached_items');
      return {
        categories: rawCats ? JSON.parse(rawCats) : [],
        items: rawItems ? JSON.parse(rawItems) : [],
      };
    } catch {
      return { categories: [], items: [] };
    }
  }

  /**
   * Cache restaurant settings (pricing, tables, printer settings).
   */
  static cacheSettings(settings: any): void {
    if (typeof window === 'undefined') return;
    try {
      localStorage.setItem('hotel_pos_cached_settings', JSON.stringify(settings));
    } catch (e) {
      console.warn('Failed to cache settings to localStorage:', e);
    }
  }

  /**
   * Retrieve cached settings.
   */
  static getCachedSettings(): any | null {
    if (typeof window === 'undefined') return null;
    try {
      const raw = localStorage.getItem('hotel_pos_cached_settings');
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  }

  /**
   * Generate next sequential deterministic offline order ID for this terminal.
   * Format: ORD-OFF-{TerminalID}-{001}
   * Clean, easily readable, avoids messy long UUID strings.
   */
  static getNextOfflineOrderId(): string {
    const termId = OfflineStorage.getTerminalId();
    let currentSeq = 1;
    try {
      const savedSeq = localStorage.getItem('hotel_pos_offline_order_seq');
      if (savedSeq) {
        currentSeq = parseInt(savedSeq, 10) + 1;
      }
      localStorage.setItem('hotel_pos_offline_order_seq', currentSeq.toString());
    } catch {
      currentSeq = Date.now() % 1000;
    }
    const padded = String(currentSeq).padStart(3, '0');
    return `ORD-OFF-${termId}-${padded}`;
  }

  /**
   * Generate next sequential deterministic offline invoice number for this terminal.
   * Format: INV-OFF-{TerminalID}-{001}
   * Never collides with other terminals even if operating concurrently offline.
   */
  static getNextOfflineInvoiceNo(): string {
    const termId = OfflineStorage.getTerminalId();
    let currentSeq = 1;
    try {
      const savedSeq = localStorage.getItem(LS_INVOICE_SEQ_KEY);
      if (savedSeq) {
        currentSeq = parseInt(savedSeq, 10) + 1;
      }
      localStorage.setItem(LS_INVOICE_SEQ_KEY, currentSeq.toString());
    } catch {
      currentSeq = Date.now() % 1000;
    }
    const padded = String(currentSeq).padStart(3, '0');
    return `INV-OFF-${termId}-${padded}`;
  }

  // --- LocalStorage Fallbacks ---
  private static getFallbackOrders(): OfflineOrder[] {
    if (typeof window === 'undefined') return [];
    try {
      const raw = localStorage.getItem(LS_FALLBACK_ORDERS_KEY);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  }

  private static getFallbackStatusUpdates(): OfflineStatusUpdate[] {
    if (typeof window === 'undefined') return [];
    try {
      const raw = localStorage.getItem(LS_FALLBACK_STATUS_KEY);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  }

  private static getFallbackMutations(): OfflineMutation[] {
    if (typeof window === 'undefined') return [];
    try {
      const raw = localStorage.getItem(LS_FALLBACK_MUTATIONS_KEY);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  }

  private static getFallbackCustomerOrders(): CustomerPendingOrder[] {
    if (typeof window === 'undefined') return [];
    try {
      const raw = localStorage.getItem(LS_FALLBACK_CUSTOMER_KEY);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  }
}
