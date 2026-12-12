import { OfflineStorage } from './offlineStorage';
import { saveOfflineOrderAtomically } from '../electronSqlite';
import type { OfflineOrder } from './types';

export type LegacyMigrationResult = {
  sourceOrderCount: number;
  migratedOrderCount: number;
  complete: boolean;
};

export function canCompleteLegacyMigration(
  sourceOrderCount: number,
  migratedOrderCount: number,
): boolean {
  return sourceOrderCount >= 0
    && migratedOrderCount >= sourceOrderCount;
}

export function getLegacyMigrationMarker(): boolean {
  if (typeof window === 'undefined') return false;
  return localStorage.getItem('_migrated_v2') === 'complete';
}

export function markLegacyMigrationComplete(): void {
  if (typeof window === 'undefined') return;
  localStorage.setItem('_migrated_v2', 'complete');
}

export async function migrateLegacyPendingOrders(): Promise<LegacyMigrationResult> {
  if (typeof window === 'undefined') {
    return { sourceOrderCount: 0, migratedOrderCount: 0, complete: true };
  }
  if (getLegacyMigrationMarker()) {
    return { sourceOrderCount: 0, migratedOrderCount: 0, complete: true };
  }

  const sourceOrders = await OfflineStorage.getOfflineOrdersQueue();
  let migratedOrderCount = 0;
  for (const order of sourceOrders as OfflineOrder[]) {
    try {
      if (await saveOfflineOrderAtomically(order)) migratedOrderCount += 1;
    } catch {
      break;
    }
  }

  const complete = canCompleteLegacyMigration(sourceOrders.length, migratedOrderCount);
  if (complete) markLegacyMigrationComplete();
  return { sourceOrderCount: sourceOrders.length, migratedOrderCount, complete };
}
