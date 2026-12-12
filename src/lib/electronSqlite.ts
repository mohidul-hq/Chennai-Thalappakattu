import type { OfflineOrder } from './offline/types';

type SqliteApi = {
  sqliteHealth: () => Promise<unknown>;
  sqliteSaveOfflineOrder: (order: OfflineOrder) => Promise<{ ok: boolean; eventId?: string }>;
  sqliteGetPendingSync: (limit?: number) => Promise<Array<Record<string, unknown>>>;
  sqliteAcknowledgeSync: (eventId: string, remoteId?: string) => Promise<unknown>;
  sqliteMarkSyncRetry: (eventId: string, error: string) => Promise<unknown>;
  sqliteGetQuarantinedSync: (limit?: number) => Promise<Array<Record<string, unknown>>>;
  sqliteRequeueSync: (eventId: string) => Promise<{ ok: boolean }>;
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
