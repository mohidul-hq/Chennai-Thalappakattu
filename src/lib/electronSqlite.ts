import type { OfflineOrder } from './offline/types';

interface SqliteActiveOrder {
  id: string;
  idempotencyKey: string;
  tableNumber: string | null;
  seatNumber: string | null;
  orderType: 'Dine-In' | 'Takeaway' | 'Customer';
  status: string;
  source: string;
  businessDateKey: string;
  subtotal: number;
  discountAmount: number;
  taxAmount: number;
  packingCharge: number;
  roundOff: number;
  totalAmount: number;
  paymentMode: string;
  isSettled: boolean;
  createdAt: number;
  updatedAt: number;
  settledAt: number | null;
  cancelledAt: number | null;
  invoiceId: string | null;
  items: Array<{
    id: number | null;
    lineId: string;
    name: string;
    price: number;
    quantity: number;
    kitchen: string | null;
    isVoided: boolean;
    isPromoFree: boolean;
    metadata: any;
  }>;
}

interface SqliteSettleResult {
  ok: boolean;
  eventId: string;
  invoiceNo: string;
  settledAt: number;
}

interface SqliteUpdateResult {
  ok: boolean;
  eventId: string;
}

interface SqliteCancelResult {
  ok: boolean;
  eventId: string;
}

interface SqliteStatusUpdateResult {
  ok: boolean;
  eventId: string;
}

interface SqliteTokenResult {
  ok: boolean;
  token: string;
  businessDate: string;
}

interface SqliteInvoiceResult {
  ok: boolean;
  invoiceNo: string;
  businessDate: string;
}

interface SqliteTableSeat {
  tableNumber: string;
  seatNumber: string;
  orderId: string | null;
  status: string;
  updatedAt: number;
}

type SqliteApi = {
  isElectron: boolean;
  sqliteHealth: () => Promise<unknown>;
  sqliteSaveOfflineOrder: (order: OfflineOrder) => Promise<{ ok: boolean; eventId?: string }>;
  sqliteGetPendingSync: (limit?: number) => Promise<Array<Record<string, unknown>>>;
  sqliteAcknowledgeSync: (eventId: string, remoteId?: string) => Promise<unknown>;
  sqliteMarkSyncRetry: (eventId: string, error: string) => Promise<unknown>;
  sqliteGetQuarantinedSync: (limit?: number) => Promise<Array<Record<string, unknown>>>;
  sqliteRequeueSync: (eventId: string) => Promise<{ ok: boolean }>;
  sqliteGetPendingServerSync: (limit?: number) => Promise<Array<Record<string, unknown>>>;
  // Server-specific sync handlers (sync_outbox_server table)
  sqliteAcknowledgeServerSync: (eventId: string) => Promise<{ ok: boolean }>;
  sqliteMarkServerSyncRetry: (eventId: string, error: string) => Promise<{ ok: boolean; retryCount?: number }>;
  sqliteGetQuarantinedServerSync: (limit?: number) => Promise<Array<Record<string, unknown>>>;
  sqliteRequeueServerSync: (eventId: string) => Promise<{ ok: boolean }>;
  sqliteEnqueuePrint: (job: any) => Promise<{ ok: boolean }>;
  sqliteMarkPrint: (jobId: string, state: string, error?: string) => Promise<{ ok: boolean }>;
  sqliteGetRecoverablePrint: (limit?: number) => Promise<any[]>;
  sqliteBackup: () => Promise<{ ok: boolean; path: string }>;
  printTcpRaw: (host: string, port: number, dataBase64: string) => Promise<{ success: boolean; message: string }>;
  getElectronVersion: () => Promise<string | null>;
  // Auto-update APIs
  checkForUpdate: () => Promise<{ status: string; message?: string }>;
  downloadUpdate: (skipBackup?: boolean) => Promise<{ status: string; message?: string }>;
  installUpdate: (skipBackup?: boolean) => Promise<{ status: string; message?: string }>;
  onUpdateAvailable: (callback: (version?: string) => void) => () => void;
  onUpdateDownloaded: (callback: (releaseNotes: string, version?: string) => void) => () => void;
  onDownloadProgress: (callback: (progress: { percent: number }) => void) => () => void;
  onUpdateChecking: (callback: () => void) => () => void;
  onUpdateNotAvailable: (callback: () => void) => () => void;
  onUpdateError: (callback: (message: string) => void) => () => void;
  onUpdateInstalled: (callback: () => void) => () => void;
  // New SQLite-first POS operations
  sqliteGetActiveOrders: (options?: { limit?: number; includeSettled?: boolean }) => Promise<SqliteActiveOrder[]>;
  sqliteSettleOrder: (payload: {
    orderId: string;
    paymentMode: string;
    splitPayment?: { cashAmount: number; upiAmount: number; cardAmount?: number };
    customInvoiceNo?: string;
    updatedData?: {
      items?: any[];
      subtotal?: number;
      discountAmount?: number;
      packingCharge?: number;
      taxAmount?: number;
      roundOff?: number;
      totalAmount?: number;
      waiterName?: string;
      customerName?: string;
    };
  }) => Promise<SqliteSettleResult>;
  sqliteUpdateOrder: (payload: {
    orderId: string;
    updatedData: {
      items?: any[];
      subtotal?: number;
      discountAmount?: number;
      packingCharge?: number;
      taxAmount?: number;
      roundOff?: number;
      totalAmount?: number;
      waiterName?: string;
      customerName?: string;
    };
  }) => Promise<SqliteUpdateResult>;
  sqliteCancelOrder: (payload: { orderId: string; reason?: string }) => Promise<SqliteCancelResult>;
  sqliteUpdateOrderStatus: (payload: { orderId: string; status: string; reason?: string }) => Promise<SqliteStatusUpdateResult>;
  sqliteGetNextToken: () => Promise<SqliteTokenResult>;
  sqliteGetNextInvoice: () => Promise<SqliteInvoiceResult>;
  sqliteGetTableSeats: () => Promise<SqliteTableSeat[]>;
  sqliteSetTableSeat: (payload: { tableNumber: string; seatNumber: string; orderId?: string; status?: string }) => Promise<{ ok: boolean }>;
  sqliteReleaseTableSeat: (payload: { tableNumber: string; seatNumber: string }) => Promise<{ ok: boolean }>;
  // Sync outbox server to MongoDB
  sqliteSyncOutboxServer: (events: any[], outletId?: string) => Promise<{ success: boolean; processed: number; errors: string[]; dbPersisted: boolean; syncedIds: string[] }>;
};

declare global {
  interface Window {
    electronAPI?: SqliteApi;
  }
}

function getSqliteApi(): SqliteApi | null {
  if (typeof window === 'undefined') return null;
  return window.electronAPI || null;
}

/**
 * Detects the Electron desktop POS environment where SQLite is the primary
 * authoritative operational database (IndexedDB is browser-only).
 */
export function isElectronDesktop(): boolean {
  return Boolean(getSqliteApi()?.isElectron);
}

export async function saveOfflineOrderAtomically(order: OfflineOrder): Promise<boolean> {
  const sqlite = getSqliteApi();
  if (!sqlite) return false;
  const result = await sqlite.sqliteSaveOfflineOrder(order);
  return result?.ok === true;
}

export async function getElectronSqliteHealth(): Promise<unknown | null> {
  const sqlite = getSqliteApi();
  if (!sqlite) return null;
  return sqlite.sqliteHealth();
}

export async function getElectronSqlitePendingSync(limit = 20): Promise<Array<Record<string, unknown>>> {
  const sqlite = getSqliteApi();
  if (!sqlite) return [];
  return sqlite.sqliteGetPendingSync(limit);
}

export async function getElectronSqlitePendingServerSync(limit = 20): Promise<Array<Record<string, unknown>>> {
  const sqlite = getSqliteApi();
  if (!sqlite) return [];
  if (typeof sqlite.sqliteGetPendingServerSync !== 'function') {
    console.error('CRITICAL: sqliteGetPendingServerSync is missing in preload. App update failed.');
    return [];
  }
  return sqlite.sqliteGetPendingServerSync(limit);
}

export async function acknowledgeElectronSqliteSync(eventId: string, remoteId?: string): Promise<boolean> {
  const sqlite = getSqliteApi();
  if (!sqlite) return false;
  const result = await sqlite.sqliteAcknowledgeSync(eventId, remoteId);
  return Boolean((result as { ok?: boolean })?.ok);
}

export async function retryElectronSqliteSync(eventId: string, error: string): Promise<boolean> {
  const sqlite = getSqliteApi();
  if (!sqlite) return false;
  const result = await sqlite.sqliteMarkSyncRetry(eventId, error);
  return Boolean((result as { ok?: boolean })?.ok);
}

export async function getElectronSqliteQuarantine(limit = 100): Promise<Array<Record<string, unknown>>> {
  const sqlite = getSqliteApi();
  if (!sqlite) return [];
  return sqlite.sqliteGetQuarantinedSync(limit);
}

export async function requeueElectronSqliteSync(eventId: string): Promise<boolean> {
  const sqlite = getSqliteApi();
  if (!sqlite) return false;
  const result = await sqlite.sqliteRequeueSync(eventId);
  return result?.ok === true;
}

// Server-specific sync handlers (sync_outbox_server table)
export async function acknowledgeElectronSqliteServerSync(eventId: string): Promise<boolean> {
  const sqlite = getSqliteApi();
  if (!sqlite) return false;
  if (typeof sqlite.sqliteAcknowledgeServerSync !== 'function') {
    console.error('CRITICAL: sqliteAcknowledgeServerSync is missing in preload. App update failed.');
    return false;
  }
  const result = await sqlite.sqliteAcknowledgeServerSync(eventId);
  return Boolean((result as { ok?: boolean })?.ok);
}

export async function retryElectronSqliteServerSync(eventId: string, error: string): Promise<boolean> {
  const sqlite = getSqliteApi();
  if (!sqlite) return false;
  if (typeof sqlite.sqliteMarkServerSyncRetry !== 'function') {
    console.error('CRITICAL: sqliteMarkServerSyncRetry is missing in preload. App update failed.');
    return false;
  }
  const result = await sqlite.sqliteMarkServerSyncRetry(eventId, error);
  return Boolean((result as { ok?: boolean })?.ok);
}

export async function getElectronSqliteQuarantineServer(limit = 100): Promise<Array<Record<string, unknown>>> {
  const sqlite = getSqliteApi();
  if (!sqlite) return [];
  if (typeof sqlite.sqliteGetQuarantinedServerSync !== 'function') {
    console.error('CRITICAL: sqliteGetQuarantinedServerSync is missing in preload. App update failed.');
    return [];
  }
  return sqlite.sqliteGetQuarantinedServerSync(limit);
}

export async function requeueElectronSqliteServerSync(eventId: string): Promise<boolean> {
  const sqlite = getSqliteApi();
  if (!sqlite) return false;
  if (typeof sqlite.sqliteRequeueServerSync !== 'function') {
    console.error('CRITICAL: sqliteRequeueServerSync is missing in preload. App update failed.');
    return false;
  }
  const result = await sqlite.sqliteRequeueServerSync(eventId);
  return result?.ok === true;
}

// New SQLite-first POS operations
export async function getSqliteActiveOrders(options?: { limit?: number; includeSettled?: boolean }): Promise<SqliteActiveOrder[]> {
  const sqlite = getSqliteApi();
  if (!sqlite) return [];
  return sqlite.sqliteGetActiveOrders(options);
}

export async function updateOrderInSqlite(payload: {
  orderId: string;
  updatedData: {
    items?: any[];
    subtotal?: number;
    discountAmount?: number;
    packingCharge?: number;
    taxAmount?: number;
    roundOff?: number;
    totalAmount?: number;
    waiterName?: string;
    customerName?: string;
  };
}): Promise<SqliteUpdateResult | null> {
  const sqlite = getSqliteApi();
  if (!sqlite) return null;
  if (typeof sqlite.sqliteUpdateOrder !== 'function') {
    console.error('CRITICAL: sqliteUpdateOrder is missing in preload. App update failed.');
    return { ok: false, eventId: '' };
  }
  return sqlite.sqliteUpdateOrder(payload);
}

export async function settleOrderInSqlite(payload: {
  orderId: string;
  paymentMode: string;
  splitPayment?: { cashAmount: number; upiAmount: number; cardAmount?: number };
  customInvoiceNo?: string;
  updatedData?: {
    items?: any[];
    subtotal?: number;
    discountAmount?: number;
    packingCharge?: number;
    taxAmount?: number;
    roundOff?: number;
    totalAmount?: number;
    waiterName?: string;
    customerName?: string;
  };
}): Promise<SqliteSettleResult | null> {
  const sqlite = getSqliteApi();
  if (!sqlite) return null;
  if (typeof sqlite.sqliteSettleOrder !== 'function') {
    console.error('CRITICAL: sqliteSettleOrder is missing in preload. App update failed.');
    return { ok: false, eventId: '', invoiceNo: '', settledAt: 0 };
  }
  return sqlite.sqliteSettleOrder(payload);
}

export async function cancelOrderInSqlite(payload: { orderId: string; reason?: string }): Promise<SqliteCancelResult | null> {
  const sqlite = getSqliteApi();
  if (!sqlite) return null;
  if (typeof sqlite.sqliteCancelOrder !== 'function') {
    console.error('CRITICAL: sqliteCancelOrder is missing in preload. App update failed.');
    return { ok: false, eventId: '' };
  }
  return sqlite.sqliteCancelOrder(payload);
}

export async function updateOrderStatusInSqlite(payload: { orderId: string; status: string; reason?: string }): Promise<SqliteStatusUpdateResult | null> {
  const sqlite = getSqliteApi();
  if (!sqlite) return null;
  if (typeof sqlite.sqliteUpdateOrderStatus !== 'function') {
    console.error('CRITICAL: sqliteUpdateOrderStatus is missing in preload. App update failed.');
    return { ok: false, eventId: '' };
  }
  return sqlite.sqliteUpdateOrderStatus(payload);
}

export async function getNextTakeawayTokenFromSqlite(): Promise<SqliteTokenResult | null> {
  const sqlite = getSqliteApi();
  if (!sqlite) return null;
  return sqlite.sqliteGetNextToken();
}

export async function getNextInvoiceFromSqlite(): Promise<SqliteInvoiceResult | null> {
  const sqlite = getSqliteApi();
  if (!sqlite) return null;
  return sqlite.sqliteGetNextInvoice();
}

export async function getSqliteTableSeats(): Promise<SqliteTableSeat[]> {
  const sqlite = getSqliteApi();
  if (!sqlite) return [];
  return sqlite.sqliteGetTableSeats();
}

export async function setSqliteTableSeat(payload: { tableNumber: string; seatNumber: string; orderId?: string; status?: string }): Promise<boolean> {
  const sqlite = getSqliteApi();
  if (!sqlite) return false;
  const result = await sqlite.sqliteSetTableSeat(payload);
  return result?.ok === true;
}

export async function releaseSqliteTableSeat(payload: { tableNumber: string; seatNumber: string }): Promise<boolean> {
  const sqlite = getSqliteApi();
  if (!sqlite) return false;
  const result = await sqlite.sqliteReleaseTableSeat(payload);
  return result?.ok === true;
}

// Sync outbox server to MongoDB via Next.js API
export async function syncElectronSqliteOutboxServer(
  events: any[],
  outletId?: string
): Promise<{ success: boolean; processed: number; errors: string[]; dbPersisted: boolean; syncedIds: string[] }> {
  const sqlite = getSqliteApi();
  if (!sqlite) {
    return { success: false, processed: 0, errors: ['SQLite API not available'], dbPersisted: false, syncedIds: [] };
  }
  return sqlite.sqliteSyncOutboxServer(events, outletId);
}

// Auto-update helpers - using shared electronAPI from preload
export async function getElectronAppVersion(): Promise<string | null> {
  if (typeof window !== 'undefined' && window.electronAPI?.getElectronVersion) {
    try {
      return await window.electronAPI.getElectronVersion();
    } catch {
      return null;
    }
  }
  return null;
}

export async function checkElectronForUpdate(): Promise<{ status: string; message?: string }> {
  if (typeof window !== 'undefined' && window.electronAPI?.checkForUpdate) {
    try {
      return await window.electronAPI.checkForUpdate();
    } catch (e: any) {
      return { status: 'error', message: e.message || 'Update check failed' };
    }
  }
  return { status: 'unavailable' };
}

export async function downloadElectronUpdate(skipBackup = false): Promise<{ status: string; message?: string }> {
  if (typeof window !== 'undefined' && window.electronAPI?.downloadUpdate) {
    try {
      return await window.electronAPI.downloadUpdate(skipBackup);
    } catch (e: any) {
      return { status: 'error', message: e.message || 'Update download failed' };
    }
  }
  return { status: 'unavailable' };
}

export async function installElectronUpdate(skipBackup = false): Promise<{ status: string; message?: string }> {
  if (typeof window !== 'undefined' && window.electronAPI?.installUpdate) {
    try {
      return await window.electronAPI.installUpdate(skipBackup);
    } catch (e: any) {
      return { status: 'error', message: e.message || 'Update install failed' };
    }
  }
  return { status: 'unavailable' };
}

export function onElectronUpdateAvailable(callback: (version?: string) => void): () => void {
  if (typeof window !== 'undefined' && window.electronAPI?.onUpdateAvailable) {
    return window.electronAPI.onUpdateAvailable(callback);
  }
  return () => {};
}

export function onElectronUpdateDownloaded(callback: (releaseNotes: string, version?: string) => void): () => void {
  if (typeof window !== 'undefined' && window.electronAPI?.onUpdateDownloaded) {
    return window.electronAPI.onUpdateDownloaded(callback);
  }
  return () => {};
}

export function onElectronDownloadProgress(callback: (progress: { percent: number }) => void): () => void {
  if (typeof window !== 'undefined' && window.electronAPI?.onDownloadProgress) {
    return window.electronAPI.onDownloadProgress(callback);
  }
  return () => {};
}

export function onElectronUpdateChecking(callback: () => void): () => void {
  if (typeof window !== 'undefined' && window.electronAPI?.onUpdateChecking) {
    return window.electronAPI.onUpdateChecking(callback);
  }
  return () => {};
}

export function onElectronUpdateError(callback: (message: string) => void): () => void {
  if (typeof window !== 'undefined' && window.electronAPI?.onUpdateError) {
    return window.electronAPI.onUpdateError(callback);
  }
  return () => {};
}

export function onElectronUpdateInstalled(callback: () => void): () => void {
  if (typeof window !== 'undefined' && window.electronAPI?.onUpdateInstalled) {
    return window.electronAPI.onUpdateInstalled(callback);
  }
  return () => {};
}

export function onElectronUpdateNotAvailable(callback: () => void): () => void {
  if (typeof window !== 'undefined' && window.electronAPI?.onUpdateNotAvailable) {
    return window.electronAPI.onUpdateNotAvailable(callback);
  }
  return () => {};
}
