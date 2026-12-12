import { describe, expect, it } from 'vitest';
import { canBeginUpdate } from './updateSafety';

describe('safe application updates', () => {
  it('requires idle billing, no print jobs, and a successful backup', () => {
    expect(canBeginUpdate(0, false, true)).toBe(true);
    expect(canBeginUpdate(1, false, true)).toBe(false);
    expect(canBeginUpdate(0, true, true)).toBe(false);
    expect(canBeginUpdate(0, false, false)).toBe(false);
  });
});
