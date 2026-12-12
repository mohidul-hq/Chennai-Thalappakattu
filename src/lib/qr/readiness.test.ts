import { describe, expect, it } from 'vitest';
import { isQrCapacityAvailable, isQrReady, QR_UNAVAILABLE_AFTER_MS } from './readiness';

const healthy = {
  posReady: true,
  sqliteHealthy: true,
  qrReceiverHealthy: true,
  relevantPrinterHealthy: true,
  updatedAt: 1000,
};

describe('QR readiness policy', () => {
  it('requires a fresh Electron heartbeat and healthy POS dependencies', () => {
    expect(isQrReady(healthy, 1000)).toBe(true);
    expect(isQrReady({ ...healthy, updatedAt: 1000 }, 1000 + QR_UNAVAILABLE_AFTER_MS + 1)).toBe(false);
    expect(isQrReady({ ...healthy, relevantPrinterHealthy: false }, 1000)).toBe(false);
  });

  it('blocks QR submissions when the configured capacity is reached', () => {
    expect(isQrCapacityAvailable(99, 100)).toBe(true);
    expect(isQrCapacityAvailable(100, 100)).toBe(false);
  });
});
