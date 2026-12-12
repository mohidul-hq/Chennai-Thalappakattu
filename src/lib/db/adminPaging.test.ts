import { describe, expect, it } from 'vitest';
import { boundedPageSize, buildKeysetQuery } from './adminPaging';

describe('Browser Admin keyset paging', () => {
  it('builds an outlet-scoped keyset predicate', () => {
    expect(buildKeysetQuery('outlet-1', { createdAt: 1000, id: 'ORD-1' })).toMatchObject({
      outletId: 'outlet-1',
    });
  });

  it('bounds page size', () => {
    expect(boundedPageSize(500, 100)).toBe(100);
    expect(boundedPageSize(0, 100)).toBe(25);
  });
});
