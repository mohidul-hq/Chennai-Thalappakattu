import { describe, expect, it } from 'vitest';
import { buildTableSeatAllocation, extractExplicitSeatKey } from './tableSlots';

describe('tableSlots stability (TT1/TT2 shifting regression)', () => {
  it('keeps TT2 on TT2 after TT1 is settled even when customerName is absent', () => {
    const tt1 = { id: 'ORD-1', seatNumber: 'TT1', customerName: null, createdAt: 1000 };
    const tt2 = { id: 'ORD-2', seatNumber: 'TT2', customerName: null, createdAt: 2000 };

    const both = buildTableSeatAllocation([tt1, tt2], 2);
    expect(both.activeOrderBySeat.get('TT1')?.id).toBe('ORD-1');
    expect(both.activeOrderBySeat.get('TT2')?.id).toBe('ORD-2');

    // Now TT1 is settled/cleared — ONLY TT2 remains
    const afterClear = buildTableSeatAllocation([tt2], 2);
    expect(afterClear.activeOrderBySeat.get('TT1')).toBeUndefined();
    expect(afterClear.activeOrderBySeat.get('TT2')?.id).toBe('ORD-2');
    expect(afterClear.seatList).toEqual(['TT1', 'TT2']);
  });

  it('prefers explicit seatNumber over customerName', () => {
    expect(extractExplicitSeatKey({ id: 'O1', seatNumber: 'TT2', customerName: 'Rahul' })).toBe('TT2');
    expect(extractExplicitSeatKey({ id: 'O2', seatNumber: null, customerName: 'Client 3' })).toBe('TT3');
    expect(extractExplicitSeatKey({ id: 'O3', seatNumber: null, customerName: 'TT4' })).toBe('TT4');
    expect(extractExplicitSeatKey({ id: 'O4', seatNumber: null, customerName: 'Window' })).toBe('Window');
  });

  it('assigns truly legacy unassigned orders deterministically without displacing explicit seats', () => {
    const explicitTt2 = { id: 'ORD-EXPLICIT', seatNumber: 'TT2', createdAt: 500 };
    const legacy = { id: 'ORD-LEGACY', seatNumber: null, customerName: null, createdAt: 1000 };

    const alloc = buildTableSeatAllocation([explicitTt2, legacy], 2);
    expect(alloc.activeOrderBySeat.get('TT2')?.id).toBe('ORD-EXPLICIT');
    expect(alloc.activeOrderBySeat.get('TT1')?.id).toBe('ORD-LEGACY');
  });
});
