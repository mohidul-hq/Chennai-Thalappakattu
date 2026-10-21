/**
 * Cryptographically secure HMAC-SHA256 session token generator and validator.
 * Universal Web Crypto API: fully compatible with Edge runtime (middleware) and Node.js.
 */

const SECRET_KEY = process.env.SESSION_SECRET || process.env.ADMIN_PASS || 'shifa_hotel_secure_key_2026';
const SESSION_TTL_MS = 8 * 60 * 60 * 1000; // 8-hour shift

async function getHmacKey(): Promise<CryptoKey> {
  const enc = new TextEncoder();
  return await crypto.subtle.importKey(
    'raw',
    enc.encode(SECRET_KEY),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify']
  );
}

export async function createSessionToken(): Promise<string> {
  const timestamp = Date.now().toString();
  const key = await getHmacKey();
  const enc = new TextEncoder();
  const data = enc.encode(`admin_session_payload:${timestamp}`);
  const sigBuffer = await crypto.subtle.sign('HMAC', key, data);
  const sigHex = Array.from(new Uint8Array(sigBuffer))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  return `${timestamp}.${sigHex}`;
}

export async function verifySessionToken(token: string | undefined | null): Promise<boolean> {
  if (!token || typeof token !== 'string') return false;

  const parts = token.split('.');
  if (parts.length !== 2) return false;

  const [timestampStr, sigHex] = parts;
  const timestamp = parseInt(timestampStr, 10);
  if (isNaN(timestamp)) return false;

  const now = Date.now();
  // Reject future timestamp beyond 60s clock skew or expired sessions beyond 8 hours
  if (timestamp > now + 60000 || now - timestamp > SESSION_TTL_MS) {
    return false;
  }

  if (sigHex.length !== 64 || !/^[0-9a-f]{64}$/i.test(sigHex)) {
    return false;
  }

  try {
    const key = await getHmacKey();
    const enc = new TextEncoder();
    const data = enc.encode(`admin_session_payload:${timestampStr}`);

    const sigBytes = new Uint8Array(
      sigHex.match(/.{1,2}/g)!.map((byte) => parseInt(byte, 16))
    );

    return await crypto.subtle.verify('HMAC', key, sigBytes, data);
  } catch {
    return false;
  }
}
