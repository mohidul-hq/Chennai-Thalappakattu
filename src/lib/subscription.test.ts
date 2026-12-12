import { describe, expect, it } from 'vitest';
import { evaluateSubscription, validateSystemClock } from './subscription';

describe('subscription policy', () => {
  const day = 24 * 60 * 60 * 1000;

  it('enters reminder and three-day grace periods', () => {
    const expiry = Date.UTC(2026, 11, 31);
    expect(evaluateSubscription(expiry, expiry - 5 * day).state).toBe('Reminder');
    expect(evaluateSubscription(expiry, expiry + day).state).toBe('Grace');
    expect(evaluateSubscription(expiry, expiry + 4 * day).state).toBe('Expired');
  });

  it('rejects invalid or rolled-back system clocks', () => {
    expect(validateSystemClock(Date.UTC(2025, 11, 31), Date.now()).valid).toBe(false);
    expect(validateSystemClock(Date.UTC(2026, 0, 1), Date.UTC(2026, 0, 1) + 11 * 60 * 1000).valid).toBe(false);
  });
});
