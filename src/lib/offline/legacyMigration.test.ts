import { describe, expect, it } from 'vitest';
import { canCompleteLegacyMigration } from './legacyMigration';

describe('legacy offline migration reconciliation', () => {
  it('requires all source orders to be reconciled', () => {
    expect(canCompleteLegacyMigration(10, 10)).toBe(true);
    expect(canCompleteLegacyMigration(10, 9)).toBe(false);
  });

  it('rejects negative source or migration counts', () => {
    expect(canCompleteLegacyMigration(-1, 0)).toBe(false);
  });
});
