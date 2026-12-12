import { describe, expect, it } from 'vitest';
import { createTableQrToken, verifyTableQrToken } from './tableToken';

describe('signed table QR tokens', () => {
  it('accepts the matching table and rejects tampering', () => {
    process.env.QR_TABLE_TOKEN_SECRET = 'staging-table-token-secret-2026';
    const token = createTableQrToken(12);
    expect(verifyTableQrToken(12, token)).toBe(true);
    expect(verifyTableQrToken(13, token)).toBe(false);
  });
});
