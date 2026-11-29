import { logoutAdmin } from '@/app/actions';

export const SESSION_DURATION_MS = 8 * 60 * 60 * 1000; // 8 hours in milliseconds

export const SESSION_STORAGE_KEYS = {
  EXPIRES_AT: 'flowpos_session_expires_at',
  LOGIN_TIME: 'flowpos_session_login_time',
  OFFLINE_ACTIVE: 'hotel_pos_offline_active',
} as const;

/**
 * Record a new 8-hour session timestamp in localStorage
 */
export function recordSessionLogin(expiresAt?: number) {
  if (typeof window === 'undefined') return;
  const now = Date.now();
  const exp = expiresAt || now + SESSION_DURATION_MS;
  try {
    localStorage.setItem(SESSION_STORAGE_KEYS.EXPIRES_AT, exp.toString());
    localStorage.setItem(SESSION_STORAGE_KEYS.LOGIN_TIME, now.toString());
  } catch {
    // ignore
  }
}

/**
 * Check if the client session has exceeded the 8-hour TTL
 */
export function isSessionExpired(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const expiresAtStr = localStorage.getItem(SESSION_STORAGE_KEYS.EXPIRES_AT);
    if (!expiresAtStr) return false;
    const expiresAt = Number(expiresAtStr);
    return !isNaN(expiresAt) && Date.now() >= expiresAt;
  } catch {
    return false;
  }
}

/**
 * Get remaining session milliseconds (0 if expired or not set)
 */
export function getSessionRemainingMs(): number {
  if (typeof window === 'undefined') return 0;
  try {
    const expiresAtStr = localStorage.getItem(SESSION_STORAGE_KEYS.EXPIRES_AT);
    if (!expiresAtStr) return SESSION_DURATION_MS;
    const expiresAt = Number(expiresAtStr);
    if (isNaN(expiresAt)) return 0;
    return Math.max(0, expiresAt - Date.now());
  } catch {
    return 0;
  }
}

/**
 * Perform lightning-fast logout for admin/cashier:
 * 1. Synchronously wipes client session storage
 * 2. Fires background cookie purge via keepalive fetch & server action
 * 3. Immediately hard-redirects to /admin/login without waiting for network latency
 */
export function quickLogout(reason: 'user' | 'expired' = 'user') {
  if (typeof window === 'undefined') return;

  // 1. Immediately wipe client credentials & session markers
  try {
    localStorage.removeItem(SESSION_STORAGE_KEYS.EXPIRES_AT);
    localStorage.removeItem(SESSION_STORAGE_KEYS.LOGIN_TIME);
    sessionStorage.removeItem(SESSION_STORAGE_KEYS.OFFLINE_ACTIVE);
    sessionStorage.clear();
  } catch {
    // ignore
  }

  // 2. Fire-and-forget background HTTP request with keepalive to wipe HttpOnly cookie
  try {
    fetch('/api/admin/logout', { method: 'POST', keepalive: true }).catch(() => {});
  } catch {
    // ignore
  }

  // 3. Fire server action in background as secondary guarantee
  try {
    logoutAdmin().catch(() => {});
  } catch {
    // ignore
  }

  // 4. Instant hard redirect to login page replacing history (prevents back-button navigation)
  const target = reason === 'expired'
    ? '/admin/login?reason=expired'
    : '/admin/login?logged_out=true';

  window.location.replace(target);
}
