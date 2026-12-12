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
  sqliteEnqueuePrint: (job: any) => Promise<{ ok: boolean }>;
  sqliteMarkPrint: (jobId: string, state: string, error?: string) => Promise<{ ok: boolean }>;
  sqliteGetRecoverablePrint: (limit?: number) => Promise<any[]>;
  sqliteBackup: () => Promise<{ ok: boolean; path: string }>;
  prepareSafeUpdate: () => Promise<{ success: boolean; error?: string }>;
  printTcpRaw: (host: string, port: number, dataBase64: string) => Promise<{ success: boolean; message: string }>;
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
  sqliteGetNextToken: () => Promise<SqliteTokenResult>;
  sqliteGetNextInvoice: () => Promise<SqliteInvoiceResult>;
  sqliteGetTableSeats: () => Promise<SqliteTableSeat[]>;
  sqliteSetTableSeat: (payload: { tableNumber: string; seatNumber: string; orderId?: string; status?: string }) => Promise<{ ok: boolean }>;
  sqliteReleaseTableSeat: (payload: { tableNumber: string; seatNumber: string }) => Promise<{ ok: boolean }>;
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

// New SQLite-first POS operations
export async function getSqliteActiveOrders(options?: { limit?: number; includeSettled?: boolean }): Promise<SqliteActiveOrder[]> {
  const sqlite = getSqliteApi();
  if (!sqlite) return [];
  return sqlite.sqliteGetActiveOrders(options);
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
  return sqlite.sqliteSettleOrder(payload);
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
  return sqlite.sqliteUpdateOrder(payload);
}

export async function cancelOrderInSqlite(payload: { orderId: string; reason?: string }): Promise<SqliteCancelResult | null> {
  const sqlite = getSqliteApi();
  if (!sqlite) return null;
  return sqlite.sqliteCancelOrder(payload);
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
