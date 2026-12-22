export type SubscriptionState =
  | 'Active'
  | 'Reminder'
  | 'Grace'
  | 'Expired';

export function evaluateSubscription(
  expiryMs: number,
  nowMs: number,
): { state: SubscriptionState; daysRemaining: number } {
  const expiryDay = 24 * 60 * 60 * 1000;
  const remaining = expiryMs - nowMs;
  const daysRemaining = Math.ceil(remaining / expiryDay);
  if (remaining > 7 * expiryDay) return { state: 'Active', daysRemaining };
  if (remaining >= 0) return { state: 'Reminder', daysRemaining };
  if (remaining >= -3 * expiryDay) return { state: 'Grace', daysRemaining };
  return { state: 'Expired', daysRemaining };
}

export function validateSystemClock(
  systemNowMs: number,
  trustedReferenceMs: number,
  minimumTrustedMs = Date.UTC(2026, 0, 1),
): { valid: boolean; reason?: string } {
  if (systemNowMs < minimumTrustedMs) {
    return { valid: false, reason: 'System clock is before 2026-01-01' };
  }
  if (trustedReferenceMs - systemNowMs > 10 * 60 * 1000) {
    return { valid: false, reason: 'System clock rollback exceeds 10 minutes' };
  }
  return { valid: true };
}
