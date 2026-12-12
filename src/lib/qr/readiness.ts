export const QR_HEARTBEAT_INTERVAL_MS = 30 * 1000;
export const QR_UNAVAILABLE_AFTER_MS = 90 * 1000;
export const QR_DEFAULT_CAPACITY = 100;

export type QrReadinessRecord = {
  posReady: boolean;
  sqliteHealthy: boolean;
  qrReceiverHealthy: boolean;
  relevantPrinterHealthy: boolean;
  updatedAt: number;
};

export function isQrReady(
  record: QrReadinessRecord | null | undefined,
  now = Date.now(),
): boolean {
  if (!record) return false;
  if (now - record.updatedAt > QR_UNAVAILABLE_AFTER_MS) return false;
  return record.posReady
    && record.sqliteHealthy
    && record.qrReceiverHealthy
    && record.relevantPrinterHealthy;
}

export function isQrCapacityAvailable(pendingCount: number, capacity = QR_DEFAULT_CAPACITY): boolean {
  return Number.isFinite(pendingCount) && pendingCount >= 0 && pendingCount < capacity;
}
