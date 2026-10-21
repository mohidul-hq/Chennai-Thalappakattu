/**
 * Cryptographically secure HMAC-SHA256 session token generator and validator.
 * Universal Web Crypto API: fully compatible with Edge runtime (middleware) and Node.js.
 */

// Secure key: Use SESSION_SECRET, or generate an instance-unique random key in production
const DEFAULT_SALT = 'shifa_pos_hmac_salt_v2_';
let runtimeEphemeralSecret: string | null = null;

function getDerivedSecret(): string {
  if (process.env.SESSION_SECRET && process.env.SESSION_SECRET.length >= 16) {
    return process.env.SESSION_SECRET;
  }
  if (process.env.NODE_ENV === 'production') {
    if (!runtimeEphemeralSecret) {
      console.warn(
        '⚠️ [SECURITY WARNING] SESSION_SECRET is not configured. Generating an instance-unique cryptographic secret to prevent token forgery.'
      );
      const bytes = new Uint8Array(32);
      crypto.getRandomValues(bytes);
      runtimeEphemeralSecret = Array.from(bytes).map((b) => b.toString(16).padStart(2, '0')).join('');
    }
    return runtimeEphemeralSecret;
  }
  const base = process.env.SESSION_SECRET || process.env.ADMIN_PASS || 'shifa_hotel_hardened_shift_key_2026';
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

export async function createSessionToken(): Promise<string> {
  const timestamp = Date.now().toString();
  const nonce = getRandomNonce();
  const key = await getHmacKey();
  const enc = new TextEncoder();
  const data = enc.encode(`admin_session_payload:${timestamp}:${nonce}`);
  const sigBuffer = await crypto.subtle.sign('HMAC', key, data);
  const sigHex = Array.from(new Uint8Array(sigBuffer))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  return `${timestamp}.${nonce}.${sigHex}`;
}

export async function verifySessionToken(token: string | undefined | null): Promise<boolean> {
  if (!token || typeof token !== 'string') return false;

  const parts = token.split('.');
  if (parts.length !== 2 && parts.length !== 3) return false;

  const timestampStr = parts[0];
  const timestamp = parseInt(timestampStr, 10);
  if (isNaN(timestamp)) return false;

  const now = Date.now();
  // Reject future timestamp beyond 60s clock skew or expired sessions beyond 8 hours
  if (timestamp > now + 60000 || now - timestamp > SESSION_TTL_MS) {
    return false;
  }

  const sigHex = parts.length === 3 ? parts[2] : parts[1];
  const nonce = parts.length === 3 ? parts[1] : '';

  if (sigHex.length !== 64 || !/^[0-9a-f]{64}$/i.test(sigHex)) {
    return false;
  }

  try {
    const key = await getHmacKey();
    const enc = new TextEncoder();
    const payloadStr = nonce
      ? `admin_session_payload:${timestampStr}:${nonce}`
      : `admin_session_payload:${timestampStr}`;
    const data = enc.encode(payloadStr);

    const sigBytes = new Uint8Array(
      sigHex.match(/.{1,2}/g)!.map((byte) => parseInt(byte, 16))
    );

    return await crypto.subtle.verify('HMAC', key, sigBytes, data);
  } catch {
    return false;
  }
}
