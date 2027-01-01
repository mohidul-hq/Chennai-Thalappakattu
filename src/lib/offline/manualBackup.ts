'use client';

import {
  getSqliteActiveOrders,
  getSqliteHistoricalZReportsClient,
  isElectronDesktop,
  upsertRemoteOrdersInSqlite,
} from '@/lib/electronSqlite';

export interface ManualBackupResult {
  success: boolean;
  sqliteBackupPath?: string | null;
  mongoConfigured?: boolean;
  pushedOrders?: number;
  pushedReports?: number;
  pulledOrders?: number;
  error?: string;
}

const LAST_AUTO_BACKUP_KEY = 'flowpos_last_auto_backup_at';
const AUTO_BACKUP_INTERVAL_MS = 30 * 60 * 1000;

/**
 * Runs a full SQLite snapshot (in Electron) and pushes SQLite orders & Z-reports
 * to MongoDB via /api/admin/manual-backup, then pulls any newer MongoDB orders
 * back into local SQLite. Works whether Electron points to localhost or Vercel.
 */
export async function runManualBackupAndSync(): Promise<ManualBackupResult> {
  const electron = isElectronDesktop();
  let sqliteBackupPath: string | null = null;
  let orders: any[] = [];
  let reports: any[] = [];

  if (electron) {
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

    try {
      orders = await getSqliteActiveOrders({ limit: 500, includeSettled: true });
    } catch {
      orders = [];
    }

    try {
      reports = await getSqliteHistoricalZReportsClient(30);
    } catch {
      reports = [];
    }
  }

  const res = await fetch('/api/admin/manual-backup', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    cache: 'no-store',
    body: JSON.stringify({
      orders: orders.length > 0 ? orders : undefined,
      reports: reports.length > 0 ? reports : undefined,
    }),
  });

  const data = await res.json().catch(() => ({ success: false, error: 'Invalid response' }));

  if (electron && Array.isArray(data?.remoteOrders) && data.remoteOrders.length > 0) {
    await upsertRemoteOrdersInSqlite(data.remoteOrders).catch(() => null);
  }

  if (data?.success && typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(LAST_AUTO_BACKUP_KEY, String(Date.now()));
    } catch {
      // ignore storage quota errors
    }
  }

  return {
    success: Boolean(data?.success),
    sqliteBackupPath: sqliteBackupPath || data?.sqliteBackupPath || null,
    mongoConfigured: Boolean(data?.mongoConfigured),
    pushedOrders: Number(data?.pushedOrders ?? 0),
    pushedReports: Number(data?.pushedReports ?? 0),
    pulledOrders: Number(data?.pulledOrders ?? 0),
    error: data?.error,
  };
}

/**
 * Throttled automatic background backup (every 30 minutes across tabs).
 * Never throws; intended for background timers.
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
    // Claim slot optimistically so concurrent tabs don't run simultaneously
    window.localStorage.setItem(LAST_AUTO_BACKUP_KEY, String(Date.now()));
    await runManualBackupAndSync();
  } catch {
    // Silent failure in background auto-backup
  }
}
