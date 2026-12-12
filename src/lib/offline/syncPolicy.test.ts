import { describe, expect, it } from 'vitest';
import {
  boundedFifoBatch,
  canRetrySync,
  detectPaymentConflict,
  nextRetryDelayMs,
  SYNC_MAX_RETRIES,
} from './syncPolicy';

describe('offline synchronization policy', () => {
  it('bounds a FIFO batch to at most 20 items', () => {
    expect(boundedFifoBatch(Array.from({ length: 100 }, (_, i) => i))).toHaveLength(20);
  });

  it('stops automatic retries at 10 attempts', () => {
    expect(canRetrySync(SYNC_MAX_RETRIES - 1)).toBe(true);
    expect(canRetrySync(SYNC_MAX_RETRIES)).toBe(false);
  });

  it('caps retry delay at five minutes', () => {
    expect(nextRetryDelayMs(100, () => 0)).toBeLessThanOrEqual(300000);
  });

  it('detects conflicting settlement payments', () => {
    expect(detectPaymentConflict(
      { paymentMode: 'Cash', totalAmount: 100 },
      { paymentMode: 'UPI', totalAmount: 100 },
    )).toBe(true);
    expect(detectPaymentConflict(
      { paymentMode: 'Cash', totalAmount: 100 },
      { paymentMode: 'Cash', totalAmount: 100 },
    )).toBe(false);
  });
});
