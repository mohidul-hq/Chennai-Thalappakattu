import type { OfflineOrder } from './offline/types';

interface SqliteActiveOrder {
  id: string;
  idempotencyKey: string;
  tableNumber: string | null;
  seatNumber: string | null;
  customerName?: string | null;
  customerPhone?: string | null;
  waiterName?: string | null;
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
  splitPayment?: any;
  notes?: string | null;
  cancelReason?: string | null;
  guestCount?: number | null;
  tokenNumber?: string | null;
  kotBatches?: any[];
  isSettled: boolean;
  createdAt: number;
  updatedAt: number;
  settledAt: number | null;
  cancelledAt: number | null;
  invoiceId: string | null;
  invoiceNo?: string | null;
  syncedAt?: number | null;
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
  batchNumber?: number | null;
  kotBatch?: any;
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
  sqliteSaveOfflineOrder: (order: OfflineOrder) => Promise<{ ok: boolean; eventId?: string; invoiceNo?: string }>;
  sqliteGetPendingSync: (limit?: number) => Promise<Array<Record<string, unknown>>>;
  sqliteAcknowledgeSync: (eventId: string, remoteId?: string) => Promise<unknown>;
  sqliteMarkSyncRetry: (eventId: string, error: string) => Promise<unknown>;
  sqliteGetQuarantinedSync: (limit?: number) => Promise<Array<Record<string, unknown>>>;
  sqliteRequeueSync: (eventId: string) => Promise<{ ok: boolean }>;
  sqliteGetPendingServerSync: (limit?: number) => Promise<Array<Record<string, unknown>>>;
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
  sqliteGetActiveOrders: (options?: { limit?: number; includeSettled?: boolean; businessDateKey?: string }) => Promise<SqliteActiveOrder[]>;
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
  sqliteTransferOrder?: (payload: { orderId: string; targetTable: string }) => Promise<{ ok: boolean; orderId?: string; tableNumber?: string }>;
  sqliteRenameOrderCustomer?: (payload: { orderId: string; customerName: string }) => Promise<{ ok: boolean; orderId?: string; customerName?: string }>;
  sqliteMergeTableOrders?: (payload: { tableNumber: string }) => Promise<{ ok: boolean; primaryOrder?: any; mergedCount?: number; error?: string }>;
  sqliteUpdateOrderStatus: (payload: { orderId: string; status: string; reason?: string }) => Promise<SqliteStatusUpdateResult>;
  sqlitePeekNextToken?: () => Promise<SqliteTokenResult>;
  sqliteGetNextToken: () => Promise<SqliteTokenResult>;
  sqlitePeekNextInvoice?: () => Promise<SqliteInvoiceResult>;
  sqliteGetNextInvoice: () => Promise<SqliteInvoiceResult>;
  sqliteGetDailySales?: (dateKey: string) => Promise<any>;
  sqliteGetHistoricalZReports?: (limit?: number) => Promise<any[]>;
  sqliteGetOrdersByDate?: (dateKey: string, limit?: number) => Promise<SqliteActiveOrder[]>;
  sqliteUpsertRemoteOrders?: (orders: any[]) => Promise<{ ok: boolean; applied: number }>;
  sqliteGetBackupQueueStatus?: (summaryOnly?: boolean) => Promise<BackupQueueStatus>;
  sqliteMarkBackupSynced?: (
    orderIds: string[],
    reportDateKeys: string[],
    orderUpdates?: Array<{ id: string; updatedAt: number }>,
    reportUpdates?: Array<{ dateKey: string; closedAt: number }>,
  ) => Promise<{ ok: boolean; markedOrders?: number; markedReports?: number }>;
  sqliteSyncCatalog?: (payload: { categories?: any[]; items?: any[]; settings?: Record<string, any> }) => Promise<{ ok: boolean }>;
  sqliteGetTableSeats: () => Promise<SqliteTableSeat[]>;
  sqliteSetTableSeat: (payload: { tableNumber: string; seatNumber: string; orderId?: string; status?: string }) => Promise<{ ok: boolean }>;
  sqliteReleaseTableSeat: (payload: { tableNumber: string; seatNumber: string }) => Promise<{ ok: boolean }>;
  sqliteGetArchivedInvoices: (limit?: number) => Promise<Array<Record<string, unknown>>>;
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
 * authoritative operational database.
 */
export function isElectronDesktop(): boolean {
  const clientApi = getSqliteApi();
  if (clientApi?.isElectron) {
    return true;
  }

  if (
    typeof process !== 'undefined'
    && (process.versions?.electron || process.env.FLOWPOS_DESKTOP === '1' || Boolean(process.env.FLOWPOS_SQLITE_PATH))
  ) {
    return true;
  }

  return false;
}

export async function saveOfflineOrderAtomically(order: OfflineOrder): Promise<boolean> {
  const sqlite = getSqliteApi();
  if (!sqlite) return false;
  const result = await sqlite.sqliteSaveOfflineOrder(order);
  return result?.ok === true;
}

export async function saveOfflineOrderWithResult(
  order: OfflineOrder,
): Promise<{ ok: boolean; eventId?: string; invoiceNo?: string } | null> {
  const sqlite = getSqliteApi();
  if (!sqlite) return null;
  return sqlite.sqliteSaveOfflineOrder(order);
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

export async function getSqliteActiveOrders(options?: { limit?: number; includeSettled?: boolean; businessDateKey?: string }): Promise<SqliteActiveOrder[]> {
  const sqlite = getSqliteApi();
  if (!sqlite) return [];
  return sqlite.sqliteGetActiveOrders(options);
}

export async function updateOrderInSqlite(payload: {
  orderId: string;
  updatedData: {
    items?: any[];
    addonItems?: any[];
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

export async function reopenOrderInSqlite(orderId: string): Promise<{
  ok: boolean;
  orderId?: string;
  invoiceNo?: string;
  tableNumber?: string;
  eventId?: string;
  error?: string;
} | null> {
  const sqlite = getSqliteApi();
  if (!sqlite) return null;
  if (typeof (sqlite as any).sqliteReopenOrder !== 'function') {
    return null;
  }
  return (sqlite as any).sqliteReopenOrder({ orderId });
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

export async function transferOrderInSqlite(payload: {
  orderId: string;
  targetTable: string;
}): Promise<{ ok: boolean; orderId?: string; tableNumber?: string } | null> {
  const sqlite = getSqliteApi();
  if (!sqlite?.sqliteTransferOrder) return null;
  try {
    return await sqlite.sqliteTransferOrder(payload);
  } catch {
    return null;
  }
}

export async function renameOrderCustomerInSqlite(payload: {
  orderId: string;
  customerName: string;
}): Promise<{ ok: boolean; orderId?: string; customerName?: string } | null> {
  const sqlite = getSqliteApi();
  if (!sqlite?.sqliteRenameOrderCustomer) return null;
  try {
    return await sqlite.sqliteRenameOrderCustomer(payload);
  } catch {
    return null;
  }
}

export async function mergeTableOrdersInSqlite(payload: {
  tableNumber: string;
}): Promise<{ ok: boolean; primaryOrder?: any; mergedCount?: number; error?: string } | null> {
  const sqlite = getSqliteApi();
  if (!sqlite?.sqliteMergeTableOrders) return null;
  try {
    return await sqlite.sqliteMergeTableOrders(payload);
  } catch {
    return null;
  }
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

export async function peekNextTakeawayTokenFromSqlite(): Promise<SqliteTokenResult | null> {
  const sqlite = getSqliteApi();
  if (!sqlite) return null;
  if (typeof sqlite.sqlitePeekNextToken === 'function') {
    return sqlite.sqlitePeekNextToken();
  }
  return sqlite.sqliteGetNextToken();
}

export async function getNextTakeawayTokenFromSqlite(): Promise<SqliteTokenResult | null> {
  const sqlite = getSqliteApi();
  if (!sqlite) return null;
  return sqlite.sqliteGetNextToken();
}

export async function peekNextInvoiceFromSqlite(): Promise<SqliteInvoiceResult | null> {
  const sqlite = getSqliteApi();
  if (!sqlite) return null;
  if (typeof sqlite.sqlitePeekNextInvoice === 'function') {
    return sqlite.sqlitePeekNextInvoice();
  }
  return sqlite.sqliteGetNextInvoice();
}

export async function getNextInvoiceFromSqlite(): Promise<SqliteInvoiceResult | null> {
  const sqlite = getSqliteApi();
  if (!sqlite) return null;
  return sqlite.sqliteGetNextInvoice();
}

export async function upsertRemoteOrdersInSqlite(orders: any[]): Promise<{ ok: boolean; applied: number }> {
  const sqlite = getSqliteApi();
  if (!sqlite || typeof sqlite.sqliteUpsertRemoteOrders !== 'function') {
    return { ok: false, applied: 0 };
  }
  return sqlite.sqliteUpsertRemoteOrders(orders);
}

export async function syncCatalogToSqlite(payload: {
  categories?: any[];
  items?: any[];
  settings?: Record<string, any>;
}): Promise<boolean> {
  const sqlite = getSqliteApi();
  if (!sqlite || typeof sqlite.sqliteSyncCatalog !== 'function') return false;
  const res = await sqlite.sqliteSyncCatalog(payload);
  return res?.ok === true;
}

export async function getSqliteDailySalesClient(dateKey: string): Promise<any | null> {
  const sqlite = getSqliteApi();
  if (!sqlite || typeof sqlite.sqliteGetDailySales !== 'function') return null;
  return sqlite.sqliteGetDailySales(dateKey);
}

export async function getSqliteHistoricalZReportsClient(limit = 30): Promise<any[]> {
  const sqlite = getSqliteApi();
  if (!sqlite || typeof sqlite.sqliteGetHistoricalZReports !== 'function') return [];
  return sqlite.sqliteGetHistoricalZReports(limit);
}

export async function getSqliteOrdersByDateClient(dateKey: string, limit = 500): Promise<SqliteActiveOrder[]> {
  const sqlite = getSqliteApi();
  if (!sqlite || typeof sqlite.sqliteGetOrdersByDate !== 'function') return [];
  return sqlite.sqliteGetOrdersByDate(dateKey, limit);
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

export async function getSqliteArchivedOrders(limit = 100): Promise<Array<Record<string, unknown>>> {
  const sqlite = getSqliteApi();
  if (!sqlite) return [];
  return sqlite.sqliteGetArchivedInvoices(limit);
}

export interface BackupQueueStatus {
  totalOrders: number;
  backedUpOrders: number;
  pendingOrdersCount: number;
  pendingOrders: any[];
  totalReports: number;
  backedUpReports: number;
  pendingReportsCount: number;
  pendingReports: any[];
}

export async function getSqliteBackupQueueStatus(summaryOnly = false): Promise<BackupQueueStatus | null> {
  const sqlite = getSqliteApi();
  if (!sqlite?.sqliteGetBackupQueueStatus) return null;
  try {
    return await sqlite.sqliteGetBackupQueueStatus(summaryOnly);
  } catch {
    return null;
  }
}

export async function markSqliteBackupSynced(
  orderIds: string[],
  reportDateKeys: string[],
  orderUpdates?: Array<{ id: string; updatedAt: number }>,
  reportUpdates?: Array<{ dateKey: string; closedAt: number }>,
): Promise<{ ok: boolean; markedOrders?: number; markedReports?: number }> {
  const sqlite = getSqliteApi();
  if (!sqlite?.sqliteMarkBackupSynced) return { ok: false };
  try {
    return await sqlite.sqliteMarkBackupSynced(orderIds, reportDateKeys, orderUpdates, reportUpdates);
  } catch {
    return { ok: false };
  }
}

export async function enqueuePrintJobInSqlite(job: {
  jobId: string;
  orderId: string;
  station: 'Kitchen' | 'FrontDesk' | 'Tandoor';
  payload: any;
}): Promise<boolean> {
  const sqlite = getSqliteApi();
  if (!sqlite?.sqliteEnqueuePrint) return false;
  try {
    const res = await sqlite.sqliteEnqueuePrint(job);
    return Boolean(res?.ok);
  } catch {
    return false;
  }
}

export async function markPrintJobInSqlite(
  jobId: string,
  state: 'Queued' | 'Dispatched' | 'Confirmed' | 'Failed',
  error?: string,
): Promise<boolean> {
  const sqlite = getSqliteApi();
  if (!sqlite?.sqliteMarkPrint) return false;
  try {
    const res = await sqlite.sqliteMarkPrint(jobId, state, error);
    return Boolean(res?.ok);
  } catch {
    return false;
  }
}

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
