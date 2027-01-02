import crypto from 'crypto';

function getSecret(): string {
  const secret = process.env.QR_TABLE_TOKEN_SECRET || process.env.SESSION_SECRET;
  if (!secret || secret.length < 16) {
    throw new Error('QR_TABLE_TOKEN_SECRET or SESSION_SECRET must contain at least 16 characters');
  }
  return secret;
}

export function createTableQrToken(tableNumber: number | string): string {
  const table = String(tableNumber).trim();
  return crypto.createHmac('sha256', getSecret()).update(`table:${table}`).digest('hex');
}

export function verifyTableQrToken(tableNumber: number | string, token: string): boolean {
  if (!token || !/^[0-9a-f]{64}$/i.test(token)) return false;
  try {
    const expected = Buffer.from(createTableQrToken(tableNumber), 'hex');
    const provided = Buffer.from(token, 'hex');
    return provided.length === expected.length && crypto.timingSafeEqual(expected, provided);
  } catch {
    return false;
  }
}
