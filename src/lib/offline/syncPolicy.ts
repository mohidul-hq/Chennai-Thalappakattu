export const SYNC_MAX_RETRIES = 10;
export const SYNC_INITIAL_BATCH_SIZE = 20;
export const SYNC_MAX_BACKOFF_MS = 5 * 60 * 1000;

export function boundedFifoBatch<T>(items: readonly T[], size = SYNC_INITIAL_BATCH_SIZE): T[] {
  if (!Array.isArray(items) || items.length === 0) return [];
  return items.slice(0, Math.max(1, Math.min(size, SYNC_INITIAL_BATCH_SIZE)));
}

export function nextRetryDelayMs(retryCount: number, random: () => number = Math.random): number {
  const exponent = Math.max(0, Math.min(retryCount, 8));
  const base = Math.min(SYNC_MAX_BACKOFF_MS, 1000 * (2 ** exponent));
  const jitter = Math.max(0, Math.min(0.25, random())) * base;
  return Math.round(Math.min(SYNC_MAX_BACKOFF_MS, base + jitter));
}

export function canRetrySync(syncAttempts: number | undefined): boolean {
  return (Number(syncAttempts) || 0) < SYNC_MAX_RETRIES;
}

export function detectPaymentConflict(
  first: { paymentMode?: string; totalAmount?: number; splitPayment?: Record<string, number> } | null,
  second: { paymentMode?: string; totalAmount?: number; splitPayment?: Record<string, number> } | null,
): boolean {
  if (!first || !second) return false;
  const firstTotal = Math.round((Number(first.totalAmount) || 0) * 100);
  const secondTotal = Math.round((Number(second.totalAmount) || 0) * 100);
  if (firstTotal !== secondTotal) return true;

  const firstSplit = first.splitPayment || {};
  const secondSplit = second.splitPayment || {};
  return String(first.paymentMode || '').toLowerCase() !== String(second.paymentMode || '').toLowerCase()
    || ['cashAmount', 'upiAmount', 'cardAmount'].some((key) =>
      Math.round((Number(firstSplit[key]) || 0) * 100)
        !== Math.round((Number(secondSplit[key]) || 0) * 100));
}
