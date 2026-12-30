import {
  OfflineOrder,
  OfflineStatusUpdate,
  OfflineMutation,
  OfflineMutationType,
  CustomerPendingOrder,
} from './types';

/**
 * Lightweight client storage helper — IndexedDB has been completely removed.
 *
 * - On Electron Desktop POS: SQLite (via IPC / node:sqlite) is the ONLY authoritative
 *   operational database. Order/status/mutation queue methods return empty arrays
 *   and are no-ops on desktop.
 * - On browser-only clients (e.g. customer QR mobile menu): lightweight localStorage
 *   is used for terminal ID, UI catalog/settings cache, and transient pending retries.
 */

const LS_TERMINAL_KEY = 'hotel_pos_terminal_id';
const LS_FALLBACK_ORDERS_KEY = 'hotel_pos_offline_orders_fallback';
const LS_FALLBACK_STATUS_KEY = 'hotel_pos_offline_status_fallback';
const LS_FALLBACK_MUTATIONS_KEY = 'hotel_pos_offline_mutations_fallback';
const LS_FALLBACK_CUSTOMER_KEY = 'hotel_pos_customer_pending_fallback';
const LS_INVOICE_SEQ_KEY = 'hotel_pos_offline_invoice_seq';

function isElectronEnvironment(): boolean {
  if (typeof window === 'undefined') return false;
  return Boolean(window.electronAPI?.isElectron);
}

function readJsonArray<T>(key: string): T[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(key);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeJsonArray<T>(key: string, items: T[]): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(key, JSON.stringify(items));
  } catch {
    // ignore quota errors
  }
}

export class OfflineStorage {
  /**
   * Retrieves or initializes a unique, durable Terminal ID for this device / browser.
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

  static async getOfflineOrdersQueue(): Promise<OfflineOrder[]> {
    if (isElectronEnvironment()) return [];
    const list = readJsonArray<OfflineOrder>(LS_FALLBACK_ORDERS_KEY);
    list.sort((a, b) => a.createdAt - b.createdAt);
    return list;
  }

  static async saveOfflineOrder(order: OfflineOrder): Promise<void> {
    if (isElectronEnvironment()) return;
    const filtered = readJsonArray<OfflineOrder>(LS_FALLBACK_ORDERS_KEY).filter((o) => o.id !== order.id);
    filtered.push(order);
    writeJsonArray(LS_FALLBACK_ORDERS_KEY, filtered);
  }

  static async removeOfflineOrder(orderId: string): Promise<void> {
    if (isElectronEnvironment()) return;
    const filtered = readJsonArray<OfflineOrder>(LS_FALLBACK_ORDERS_KEY).filter((o) => o.id !== orderId);
    writeJsonArray(LS_FALLBACK_ORDERS_KEY, filtered);
  }

  static async getOfflineStatusQueue(): Promise<OfflineStatusUpdate[]> {
    if (isElectronEnvironment()) return [];
    const list = readJsonArray<OfflineStatusUpdate>(LS_FALLBACK_STATUS_KEY);
    list.sort((a, b) => a.timestamp - b.timestamp);
    return list;
  }

  static async saveOfflineStatusUpdate(update: OfflineStatusUpdate): Promise<void> {
    if (isElectronEnvironment()) return;
    const filtered = readJsonArray<OfflineStatusUpdate>(LS_FALLBACK_STATUS_KEY).filter((u) => u.id !== update.id);
    filtered.push(update);
    writeJsonArray(LS_FALLBACK_STATUS_KEY, filtered);
  }

  static async queueOfflineStatusUpdate(orderId: string, status: string, reason?: string): Promise<void> {
    if (isElectronEnvironment()) return;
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

  static async removeOfflineStatusUpdate(id: string): Promise<void> {
    if (isElectronEnvironment()) return;
    const filtered = readJsonArray<OfflineStatusUpdate>(LS_FALLBACK_STATUS_KEY).filter((u) => u.id !== id);
    writeJsonArray(LS_FALLBACK_STATUS_KEY, filtered);
  }

  static async getOfflineMutationsQueue(): Promise<OfflineMutation[]> {
    if (isElectronEnvironment()) return [];
    const list = readJsonArray<OfflineMutation>(LS_FALLBACK_MUTATIONS_KEY);
    list.sort((a, b) => a.timestamp - b.timestamp);
    return list;
  }

  static async saveOfflineMutation(mutation: OfflineMutation): Promise<void> {
    if (isElectronEnvironment()) return;
    const filtered = readJsonArray<OfflineMutation>(LS_FALLBACK_MUTATIONS_KEY).filter((m) => m.id !== mutation.id);
    filtered.push(mutation);
    writeJsonArray(LS_FALLBACK_MUTATIONS_KEY, filtered);
  }

  static async queueOfflineMutation(
    type: OfflineMutationType,
    payload: Record<string, any>,
    idempotencyKey?: string,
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
    if (isElectronEnvironment()) return;
    const filtered = readJsonArray<OfflineMutation>(LS_FALLBACK_MUTATIONS_KEY).filter((m) => m.id !== id);
    writeJsonArray(LS_FALLBACK_MUTATIONS_KEY, filtered);
  }

  static async getCustomerPendingOrders(): Promise<CustomerPendingOrder[]> {
    const list = readJsonArray<CustomerPendingOrder>(LS_FALLBACK_CUSTOMER_KEY);
    list.sort((a, b) => a.createdAt - b.createdAt);
    return list;
  }

  static async saveCustomerPendingOrder(order: CustomerPendingOrder): Promise<void> {
    const filtered = readJsonArray<CustomerPendingOrder>(LS_FALLBACK_CUSTOMER_KEY).filter(
      (o) => o.idempotencyKey !== order.idempotencyKey,
    );
    filtered.push(order);
    writeJsonArray(LS_FALLBACK_CUSTOMER_KEY, filtered);
  }

  static async removeCustomerPendingOrder(idempotencyKey: string): Promise<void> {
    const filtered = readJsonArray<CustomerPendingOrder>(LS_FALLBACK_CUSTOMER_KEY).filter(
      (o) => o.idempotencyKey !== idempotencyKey,
    );
    writeJsonArray(LS_FALLBACK_CUSTOMER_KEY, filtered);
  }

  static cacheMenuCatalog(categories: any[], items: any[]): void {
    if (typeof window === 'undefined') return;
    try {
      localStorage.setItem('hotel_pos_cached_categories', JSON.stringify(categories));
      localStorage.setItem('hotel_pos_cached_items', JSON.stringify(items));
      localStorage.setItem('hotel_pos_cached_catalog_time', Date.now().toString());
    } catch {
      // ignore
    }
  }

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

  static cacheSettings(settings: any): void {
    if (typeof window === 'undefined') return;
    try {
      localStorage.setItem('hotel_pos_cached_settings', JSON.stringify(settings));
    } catch {
      // ignore
    }
  }

  static getCachedSettings(): any | null {
    if (typeof window === 'undefined') return null;
    try {
      const raw = localStorage.getItem('hotel_pos_cached_settings');
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  }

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
    return `ORD-OFF-${termId}-${String(currentSeq).padStart(3, '0')}`;
  }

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
    return `INV-OFF-${termId}-${String(currentSeq).padStart(3, '0')}`;
  }
}
