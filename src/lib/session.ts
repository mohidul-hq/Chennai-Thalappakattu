/**
 * Cryptographically secure HMAC-SHA256 session token generator and validator.
 * Universal Web Crypto API: fully compatible with Edge runtime (middleware) and Node.js.
 */

// Secure key: Use SESSION_SECRET, or derive a stable secret from system credentials
const DEFAULT_SALT = 'shifa_pos_hmac_salt_v2_';

function getDerivedSecret(): string {
  if (process.env.SESSION_SECRET && process.env.SESSION_SECRET.length >= 16) {
    return process.env.SESSION_SECRET;
  }
  if (process.env.NODE_ENV === 'production') {
    throw new Error('SESSION_SECRET must contain at least 16 characters in production');
  }
  const base =
    process.env.SESSION_SECRET ||
    process.env.ADMIN_PASS ||
    process.env.MAINTENANCE_PASSWORD ||
    'flowpos_hmac_production_shift_salt_2026';
  return `${DEFAULT_SALT}${base}`;
}

const SESSION_TTL_MS = 8 * 60 * 60 * 1000; // 8-hour shift

async function getHmacKey(): Promise<CryptoKey> {
  const enc = new TextEncoder();
  return await crypto.subtle.importKey(
    'raw',
    enc.encode(getDerivedSecret()),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify']
  );
}

function getRandomNonce(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export type SessionRole = 'admin' | 'staff';

export async function createSessionToken(role: SessionRole = 'admin'): Promise<string> {
  const timestamp = Date.now().toString();
  const nonce = getRandomNonce();
  const safeRole: SessionRole = role === 'staff' ? 'staff' : 'admin';
  const key = await getHmacKey();
  const enc = new TextEncoder();
  const data = enc.encode(`admin_session_payload:${timestamp}:${nonce}:${safeRole}`);
  const sigBuffer = await crypto.subtle.sign('HMAC', key, data);
  const sigHex = Array.from(new Uint8Array(sigBuffer))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  return `${timestamp}.${nonce}.${safeRole}.${sigHex}`;
}

export async function parseSessionToken(
  token: string | undefined | null
): Promise<{ valid: boolean; role: SessionRole | null }> {
  if (!token || typeof token !== 'string') return { valid: false, role: null };

  const parts = token.split('.');
  if (parts.length !== 2 && parts.length !== 3 && parts.length !== 4) {
    return { valid: false, role: null };
  }

  const timestampStr = parts[0];
  const timestamp = parseInt(timestampStr, 10);
  if (isNaN(timestamp)) return { valid: false, role: null };

  const now = Date.now();
  // Reject future timestamp beyond 60s clock skew or expired sessions beyond 8 hours
  if (timestamp > now + 60000 || now - timestamp > SESSION_TTL_MS) {
    return { valid: false, role: null };
  }

  const sigHex = parts[parts.length - 1];
  const nonce = parts.length >= 3 ? parts[1] : '';
  const role: SessionRole = parts.length === 4 && parts[2] === 'staff' ? 'staff' : 'admin';

  if (sigHex.length !== 64 || !/^[0-9a-f]{64}$/i.test(sigHex)) {
    return { valid: false, role: null };
  }

  try {
    const key = await getHmacKey();
    const enc = new TextEncoder();
    const payloadStr =
      parts.length === 4
        ? `admin_session_payload:${timestampStr}:${nonce}:${role}`
        : nonce
          ? `admin_session_payload:${timestampStr}:${nonce}`
          : `admin_session_payload:${timestampStr}`;
    const data = enc.encode(payloadStr);

    const sigBytes = new Uint8Array(
      sigHex.match(/.{1,2}/g)!.map((byte) => parseInt(byte, 16))
    );

    const valid = await crypto.subtle.verify('HMAC', key, sigBytes, data);
    return { valid, role: valid ? role : null };
  } catch {
    return { valid: false, role: null };
  }
}

export async function verifySessionToken(token: string | undefined | null): Promise<boolean> {
  const parsed = await parseSessionToken(token);
  return parsed.valid;
}

export async function getSessionRole(token: string | undefined | null): Promise<SessionRole | null> {
  const parsed = await parseSessionToken(token);
  return parsed.valid ? parsed.role : null;
}
