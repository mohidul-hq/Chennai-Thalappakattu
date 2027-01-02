'use client';

import {
  getSqliteBackupQueueStatus,
  isElectronDesktop,
  markSqliteBackupSynced,
  upsertRemoteOrdersInSqlite,
  type BackupQueueStatus,
} from '@/lib/electronSqlite';

export interface ManualBackupResult {
  success: boolean;
  sqliteBackupPath?: string | null;
  mongoConfigured?: boolean;
  pushedOrders?: number;
  pushedReports?: number;
  pulledOrders?: number;
  alreadyUpToDate?: boolean;
  error?: string;
}

const LAST_AUTO_BACKUP_KEY = 'flowpos_last_auto_backup_at';
const AUTO_BACKUP_INTERVAL_MS = 30 * 60 * 1000;

export const BACKUP_UPDATED_EVENT = 'flowpos:backup-updated';

export async function fetchBackupQueueStatus(summaryOnly = false): Promise<BackupQueueStatus | null> {
  if (!isElectronDesktop()) return null;
  return getSqliteBackupQueueStatus(summaryOnly);
}

function emitBackupUpdated() {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(BACKUP_UPDATED_EVENT));
  }
}

/**
 * Runs a local SQLite WAL-safe snapshot (in Electron) and pushes ONLY unbacked-up
 * SQLite orders & Z-reports to MongoDB via /api/admin/manual-backup.
 * Once MongoDB confirms persistence, marks those exact records as backed up in SQLite
 * so they are removed from the queue and never re-uploaded unless modified.
 */
export async function runManualBackupAndSync(options?: {
  skipSnapshotIfUpToDate?: boolean;
}): Promise<ManualBackupResult> {
  const electron = isElectronDesktop();
  let sqliteBackupPath: string | null = null;
  let pendingOrders: any[] = [];
  let pendingReports: any[] = [];

  if (electron) {
    const queueStatus = await getSqliteBackupQueueStatus();
    if (queueStatus) {
      pendingOrders = Array.isArray(queueStatus.pendingOrders) ? queueStatus.pendingOrders : [];
      pendingReports = Array.isArray(queueStatus.pendingReports) ? queueStatus.pendingReports : [];
    }

    const nothingPending = pendingOrders.length === 0 && pendingReports.length === 0;
    if (!nothingPending || !options?.skipSnapshotIfUpToDate) {
      try {
        const api = (window as any).electronAPI;
        if (api?.sqliteBackup) {
          const snap = await api.sqliteBackup().catch(() => null);
          if (typeof snap === 'string') {
            sqliteBackupPath = snap;
          } else if (snap && typeof snap === 'object' && snap.path) {
            sqliteBackupPath = String(snap.path);
          }
        }
      } catch {
        // Non-fatal: continue with cloud sync
      }
    }

    if (nothingPending && options?.skipSnapshotIfUpToDate) {
      return {
        success: true,
        sqliteBackupPath,
        mongoConfigured: true,
        pushedOrders: 0,
        pushedReports: 0,
        pulledOrders: 0,
        alreadyUpToDate: true,
      };
    }
  }

  const res = await fetch('/api/admin/manual-backup', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    cache: 'no-store',
    body: JSON.stringify({
      orders: pendingOrders.length > 0 ? pendingOrders : undefined,
      reports: pendingReports.length > 0 ? pendingReports : undefined,
    }),
  });

  const data = await res.json().catch(() => ({ success: false, error: 'Invalid response' }));

  if (electron && data?.success && data?.mongoConfigured) {
    const orderUpdates = pendingOrders
      .map((o: any) => ({
        id: String(o?.id || o?.orderId || ''),
        updatedAt: Number(o?.updatedAt || o?.settledAt || o?.createdAt || 0),
      }))
      .filter((u: any) => Boolean(u.id));
    const reportUpdates = pendingReports
      .map((r: any) => ({
        dateKey: String(r?.dateKey || ''),
        closedAt: Number(r?.closedAt || 0),
      }))
      .filter((u: any) => Boolean(u.dateKey));
    const orderIds = orderUpdates.map((u: any) => u.id);
    const reportDateKeys = reportUpdates.map((u: any) => u.dateKey);
    if (orderIds.length > 0 || reportDateKeys.length > 0) {
      await markSqliteBackupSynced(orderIds, reportDateKeys, orderUpdates, reportUpdates).catch(() => null);
    }
  }

  if (electron && Array.isArray(data?.remoteOrders) && data.remoteOrders.length > 0) {
    await upsertRemoteOrdersInSqlite(data.remoteOrders).catch(() => null);
  }

  if (data?.success && typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(LAST_AUTO_BACKUP_KEY, String(Date.now()));
    } catch {
      // ignore storage quota errors
    }
    emitBackupUpdated();
  }

  return {
    success: Boolean(data?.success),
    sqliteBackupPath: sqliteBackupPath || data?.sqliteBackupPath || null,
    mongoConfigured: Boolean(data?.mongoConfigured),
    pushedOrders: Number(data?.pushedOrders ?? 0),
    pushedReports: Number(data?.pushedReports ?? 0),
    pulledOrders: Number(data?.pulledOrders ?? 0),
    alreadyUpToDate: electron && pendingOrders.length === 0 && pendingReports.length === 0,
    error: data?.error,
  };
}

/**
 * Throttled automatic background backup (every 30 minutes across tabs).
 * Skips redundant work if no unbacked-up records exist in SQLite.
 */
export async function runAutoBackupIfDue(force = false): Promise<void> {
  if (typeof window === 'undefined') return;
  if (typeof navigator !== 'undefined' && !navigator.onLine) return;

  try {
    if (!force) {
      const lastRaw = window.localStorage.getItem(LAST_AUTO_BACKUP_KEY);
      const lastAt = lastRaw ? Number(lastRaw) : 0;
      if (Number.isFinite(lastAt) && Date.now() - lastAt < AUTO_BACKUP_INTERVAL_MS - 15_000) {
        return;
      }
    }
    window.localStorage.setItem(LAST_AUTO_BACKUP_KEY, String(Date.now()));
    await runManualBackupAndSync({ skipSnapshotIfUpToDate: true });
  } catch {
    // Silent failure in background auto-backup
  }
}
