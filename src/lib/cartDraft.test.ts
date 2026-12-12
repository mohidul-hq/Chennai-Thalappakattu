import { describe, expect, it } from 'vitest';
import { getCartDraftKey, normalizeCartTable, normalizeCartSeat } from './cartDraft';

describe('cart draft isolation', () => {
  it('keeps dine-in and takeaway drafts separate', () => {
    expect(getCartDraftKey('Takeaway', 'Takeaway')).toBe('Takeaway');
    expect(getCartDraftKey('Dine-In', '1')).toBe('T1');
  });

  it('isolates table seats instead of overwriting one table draft', () => {
    expect(getCartDraftKey('Dine-In', 'T1', 'TT1')).toBe('T1::TT1');
    expect(getCartDraftKey('Dine-In', 'T1', 'TT2')).toBe('T1::TT2');
  });

  it('normalizes table and seat names', () => {
    expect(normalizeCartTable(' table 12 ')).toBe('12');
    expect(normalizeCartTable('T12')).toBe('12');
    expect(normalizeCartSeat('tt3')).toBe('TT3');
    expect(normalizeCartSeat('Customer 1')).toBeNull();
  });
});
