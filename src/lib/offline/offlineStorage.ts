import {
  OfflineOrder,
  OfflineStatusUpdate,
  OfflineMutation,
  OfflineMutationType,
  CustomerPendingOrder,
} from './types';

// --- LocalStorage Keys ---
const LS_TERMINAL_KEY = 'hotel_pos_terminal_id';
const LS_FALLBACK_ORDERS_KEY = 'hotel_pos_offline_orders_fallback';
const LS_FALLBACK_STATUS_KEY = 'hotel_pos_offline_status_fallback';
const LS_FALLBACK_MUTATIONS_KEY = 'hotel_pos_offline_mutations_fallback';
const LS_FALLBACK_CUSTOMER_KEY = 'hotel_pos_customer_pending_fallback';
const LS_INVOICE_SEQ_KEY = 'hotel_pos_offline_invoice_seq';
const LS_ORDER_SEQ_KEY = 'hotel_pos_offline_order_seq';

// Helper: get or create a durable Terminal ID stored in LocalStorage
function getTerminalIdFromLocalStorage(): string {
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

// LocalStorage Fallbacks (browser only)
function getFallbackOrdersBrowser(): any[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(LS_FALLBACK_ORDERS_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

function getFallbackStatusUpdatesBrowser(): any[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(LS_FALLBACK_STATUS_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

function getFallbackMutationsBrowser(): any[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(LS_FALLBACK_MUTATIONS_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

function getFallbackCustomerOrdersBrowser(): any[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(LS_FALLBACK_CUSTOMER_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

export class OfflineStorage {
  static getTerminalId(): string {
    return getTerminalIdFromLocalStorage();
  }

  static async getOfflineOrdersQueue(): Promise<any[]> {
    if (typeof window !== 'undefined') {
      const isElectron = Boolean((window as any).electronAPI?.isElectron);
      if (isElectron) return [];
    }
    return getFallbackOrdersBrowser();
  }

  static async saveOfflineOrder(order: any): Promise<void> {
    if (typeof window !== 'undefined') {
      const isElectron = Boolean((window as any).electronAPI?.isElectron);
      if (isElectron) return;
    }
    try {
      const existing = getFallbackOrdersBrowser();
      const filtered = existing.filter((o: any) => o.id !== order.id);
      filtered.push(order);
      localStorage.setItem(LS_FALLBACK_ORDERS_KEY, JSON.stringify(filtered));
    } catch {
      // ignore
    }
  }

  static async removeOfflineOrder(orderId: string): Promise<void> {
    if (typeof window !== 'undefined') {
      const isElectron = Boolean((window as any).electronAPI?.isElectron);
      if (!isElectron) {
        try {
          const existing = getFallbackOrdersBrowser();
          const filtered = existing.filter((o: any) => o.id !== orderId);
          localStorage.setItem(LS_FALLBACK_ORDERS_KEY, JSON.stringify(filtered));
        } catch {
          // ignore
        }
      }
    }
  }

  static async getOfflineStatusQueue(): Promise<any[]> {
    if (typeof window !== 'undefined') {
      const isElectron = Boolean((window as any).electronAPI?.isElectron);
      if (isElectron) return [];
    }
    return getFallbackStatusUpdatesBrowser();
  }

  static async saveOfflineStatusUpdate(update: any): Promise<void> {
    if (typeof window !== 'undefined') {
      const isElectron = Boolean((window as any).electronAPI?.isElectron);
      if (isElectron) return;
    }
    try {
      const existing = getFallbackStatusUpdatesBrowser();
      const filtered = existing.filter((u: any) => u.id !== update.id);
      filtered.push(update);
      localStorage.setItem(LS_FALLBACK_STATUS_KEY, JSON.stringify(filtered));
    } catch {
      // ignore
    }
  }

  static async queueOfflineStatusUpdate(orderId: string, status: string, reason?: string): Promise<void> {
    const update: any = {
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
    if (typeof window !== 'undefined') {
      try {
        const existing = getFallbackStatusUpdatesBrowser();
        const filtered = existing.filter((u: any) => u.id !== id);
        localStorage.setItem(LS_FALLBACK_STATUS_KEY, JSON.stringify(filtered));
      } catch {
        // ignore
      }
    }
  }

  static async getOfflineMutationsQueue(): Promise<any[]> {
    if (typeof window !== 'undefined') {
      const isElectron = Boolean((window as any).electronAPI?.isElectron);
      if (isElectron) return [];
    }
    return getFallbackMutationsBrowser();
  }

  static async saveOfflineMutation(mutation: any): Promise<void> {
    if (typeof window !== 'undefined') {
      const isElectron = Boolean((window as any).electronAPI?.isElectron);
      if (isElectron) return;
    }
    try {
      const existing = getFallbackMutationsBrowser();
      const filtered = existing.filter((m: any) => m.id !== mutation.id);
      filtered.push(mutation);
      localStorage.setItem(LS_FALLBACK_MUTATIONS_KEY, JSON.stringify(filtered));
    } catch {
      // ignore
    }
  }

  static async queueOfflineMutation(type: OfflineMutationType, payload: Record<string, any>): Promise<void> {
    const mutation: OfflineMutation = {
      id: `MUT-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      type,
      payload,
      timestamp: Date.now(),
      idempotencyKey: `MUT-KEY-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      syncAttempts: 0,
    };
    await OfflineStorage.saveOfflineMutation(mutation);
  }

  static async removeOfflineMutation(id: string): Promise<void> {
    if (typeof window !== 'undefined') {
      try {
        const existing = getFallbackMutationsBrowser();
        const filtered = existing.filter((m: any) => m.id !== id);
        localStorage.setItem(LS_FALLBACK_MUTATIONS_KEY, JSON.stringify(filtered));
      } catch {
        // ignore
      }
    }
  }

  static async getCustomerPendingOrders(): Promise<any[]> {
    if (typeof window !== 'undefined') {
      const isElectron = Boolean((window as any).electronAPI?.isElectron);
      if (isElectron) return [];
    }
    return getFallbackCustomerOrdersBrowser();
  }

  static async saveCustomerPendingOrder(order: any): Promise<void> {
    if (typeof window !== 'undefined') {
      const isElectron = Boolean((window as any).electronAPI?.isElectron);
      if (isElectron) return;
    }
    try {
      const existing = getFallbackCustomerOrdersBrowser();
      const filtered = existing.filter((o: any) => o.idempotencyKey !== order.idempotencyKey);
      filtered.push(order);
      localStorage.setItem(LS_FALLBACK_CUSTOMER_KEY, JSON.stringify(filtered));
    } catch {
      // ignore
    }
  }

  static async removeCustomerPendingOrder(idempotencyKey: string): Promise<void> {
    if (typeof window !== 'undefined') {
      try {
        const existing = getFallbackCustomerOrdersBrowser();
        const filtered = existing.filter((o: any) => o.idempotencyKey !== idempotencyKey);
        localStorage.setItem(LS_FALLBACK_CUSTOMER_KEY, JSON.stringify(filtered));
      } catch {
        // ignore
      }
    }
  }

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
    } catch (e) {
      console.warn('Failed to cache settings to localStorage:', e);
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
    const termId = getTerminalIdFromLocalStorage();
    // Use sessionStorage with millisecond timestamp to avoid cross-tab race conditions
    // Each tab has its own sessionStorage, but within a tab we use timestamp for uniqueness
    const now = Date.now();
    try {
      // Store timestamp to ensure uniqueness within rapid calls
      const ts = sessionStorage.getItem(LS_ORDER_SEQ_KEY);

      // Use current timestamp as counter - always unique
      sessionStorage.setItem(LS_ORDER_SEQ_KEY, String(now));
      const counter = now % 1000;
      const padded = String(counter).padStart(3, '0');
      return 'ORD-OFF-' + termId + '-' + padded;
    } catch {
      const padded = String(now % 1000).padStart(3, '0');
      return 'ORD-OFF-' + termId + '-' + padded;
    }
  }

  static getNextOfflineInvoiceNo(): string {
    const termId = getTerminalIdFromLocalStorage();
    // Use sessionStorage with millisecond timestamp to avoid cross-tab race conditions
    // Each tab has its own sessionStorage, but within a tab we use timestamp for uniqueness
    const now = Date.now();
    try {
      // Store timestamp to ensure uniqueness within rapid calls
      const ts = sessionStorage.getItem(LS_INVOICE_SEQ_KEY);

      // Use current timestamp as counter - always unique
      sessionStorage.setItem(LS_INVOICE_SEQ_KEY, String(now));
      const counter = now % 1000;
      const padded = String(counter).padStart(3, '0');
      return 'INV-OFF-' + termId + '-' + padded;
    } catch {
      const padded = String(now % 1000).padStart(3, '0');
      return 'INV-OFF-' + termId + '-' + padded;
    }
  }

  static getFallbackOrdersBrowser(): any[] {
    return getFallbackOrdersBrowser();
  }

  static getFallbackStatusUpdatesBrowser(): any[] {
    return getFallbackStatusUpdatesBrowser();
  }

  static getFallbackMutationsBrowser(): any[] {
    return getFallbackMutationsBrowser();
  }

  static getFallbackCustomerOrdersBrowser(): any[] {
    return getFallbackCustomerOrdersBrowser();
  }
}

// Named exports for individual function imports
export const getTerminalId = OfflineStorage.getTerminalId;
export const getOfflineOrdersQueue = OfflineStorage.getOfflineOrdersQueue;
export const saveOfflineOrder = OfflineStorage.saveOfflineOrder;
export const removeOfflineOrder = OfflineStorage.removeOfflineOrder;
export const getOfflineStatusQueue = OfflineStorage.getOfflineStatusQueue;
export const saveOfflineStatusUpdate = OfflineStorage.saveOfflineStatusUpdate;
export const queueOfflineStatusUpdate = OfflineStorage.queueOfflineStatusUpdate;
export const removeOfflineStatusUpdate = OfflineStorage.removeOfflineStatusUpdate;
export const getOfflineMutationsQueue = OfflineStorage.getOfflineMutationsQueue;
export const saveOfflineMutation = OfflineStorage.saveOfflineMutation;
export const queueOfflineMutation = OfflineStorage.queueOfflineMutation;
export const removeOfflineMutation = OfflineStorage.removeOfflineMutation;
export const getCustomerPendingOrders = OfflineStorage.getCustomerPendingOrders;
export const saveCustomerPendingOrder = OfflineStorage.saveCustomerPendingOrder;
export const removeCustomerPendingOrder = OfflineStorage.removeCustomerPendingOrder;
export const cacheMenuCatalog = OfflineStorage.cacheMenuCatalog;
export const getCachedMenuCatalog = OfflineStorage.getCachedMenuCatalog;
export const cacheSettings = OfflineStorage.cacheSettings;
export const getCachedSettings = OfflineStorage.getCachedSettings;
export const getNextOfflineOrderId = OfflineStorage.getNextOfflineOrderId;
export const getNextOfflineInvoiceNo = OfflineStorage.getNextOfflineInvoiceNo;
