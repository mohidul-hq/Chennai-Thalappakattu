export const PERFORMANCE_TARGETS_MS = {
  printDispatch: 50,
  nextOrderUi: 100,
  localSaveAndDispatch: 1000,
  qrAcknowledgment: 5000,
  qrPendingStatus: 10000,
};

export function percentile(values: readonly number[], percentile: number): number | null {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const rank = Math.max(0, Math.ceil((percentile / 100) * sorted.length) - 1);
  return sorted[rank];
}

export function meetsTarget(observedMs: number, targetMs: number): boolean {
  return Number.isFinite(observedMs) && observedMs <= targetMs;
}
