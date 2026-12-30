/**
 * Deterministic Table Seat Slot Mapping Helper
 *
 * Guarantees that multi-client seats on a table (TT1, TT2, TT3, ...) keep their
 * exact assigned slot identities permanently until settled/cancelled.
 *
 * ROOT CAUSE FIXED:
 * Previously, POSClient ignored `order.seatNumber` and only checked
 * `order.customerName`. When an order reloaded from SQLite without
 * `customerName`, it fell into `unassignedOrders`, which greedily placed it
 * into the first free slot — so when TT1 became vacant, TT2 automatically
 * jumped to TT1!
 */

export interface SeatOrderLike {
  id: string;
  seatNumber?: string | null;
  customerName?: string | null;
  createdAt?: number | string | null;
  [key: string]: any;
}

export interface TableSeatAllocation<T extends SeatOrderLike = SeatOrderLike> {
  activeOrderBySeat: Map<string, T>;
  seatList: string[];
  maxSeatIdx: number;
}

export function extractExplicitSeatKey(order: SeatOrderLike | null | undefined): string | null {
  if (!order) return null;

  // 1. Always trust explicit persisted `seatNumber` first (e.g. "TT2")
  const rawSeat = String(order.seatNumber || '').trim();
  if (rawSeat) {
    const seatMatch = rawSeat.match(/^(?:TT|Client\s*|Seat\s*)(\d+)$/i);
    if (seatMatch) {
      return `TT${parseInt(seatMatch[1], 10)}`;
    }
    return rawSeat;
  }

  // 2. Fallback to `customerName` if it encodes a seat label (e.g. "TT2", "Client 2")
  const rawName = String(order.customerName || '').trim();
  if (rawName) {
    const nameMatch = rawName.match(/^(?:TT|Client\s*)(\d+)/i);
    if (nameMatch) {
      return `TT${parseInt(nameMatch[1], 10)}`;
    }
    return rawName;
  }

  return null;
}

/**
 * Computes stable seat-to-order assignments for a single table.
 * - Orders with explicit `seatNumber` or `customerName` ALWAYS stay on their own seat.
 * - Truly unassigned orders (no seatNumber AND no customerName, e.g. legacy order)
 *   are sorted by creation time and assigned deterministically without shifting any
 *   explicitly seated order.
 * - When TT1 is cleared, an order on TT2 remains on TT2 — TT1 simply turns green (Available).
 */
export function buildTableSeatAllocation<T extends SeatOrderLike>(
  ordersOnTable: T[],
  configuredSeatCount = 2,
): TableSeatAllocation<T> {
  const activeOrderBySeat = new Map<string, T>();
  const unassignedOrders: T[] = [];

  for (const ord of ordersOnTable || []) {
    if (!ord) continue;
    const explicitSeat = extractExplicitSeatKey(ord);
    if (explicitSeat && !activeOrderBySeat.has(explicitSeat)) {
      activeOrderBySeat.set(explicitSeat, ord);
    } else if (explicitSeat && activeOrderBySeat.has(explicitSeat)) {
      // Rare collision (two distinct orders with identical name): keep original in seat,
      // place second in next free TT slot without displacing the first.
      unassignedOrders.push(ord);
    } else {
      unassignedOrders.push(ord);
    }
  }

  // Sort unassigned orders stably by creation time then id so order never flickers
  unassignedOrders.sort((a, b) => {
    const ta = Number(a.createdAt || 0) || 0;
    const tb = Number(b.createdAt || 0) || 0;
    if (ta !== tb) return ta - tb;
    return String(a.id || '').localeCompare(String(b.id || ''));
  });

  for (const ord of unassignedOrders) {
    let seatIdx = 1;
    while (activeOrderBySeat.has(`TT${seatIdx}`)) {
      seatIdx += 1;
    }
    activeOrderBySeat.set(`TT${seatIdx}`, ord);
  }

  let maxSeatIdx = Math.max(configuredSeatCount || 2, 1);
  activeOrderBySeat.forEach((_, seatKey) => {
    const match = seatKey.match(/^TT(\d+)$/i);
    if (match) {
      maxSeatIdx = Math.max(maxSeatIdx, parseInt(match[1], 10));
    }
  });

  const seatList: string[] = [];
  for (let i = 1; i <= maxSeatIdx; i += 1) {
    seatList.push(`TT${i}`);
  }
  activeOrderBySeat.forEach((_, seatKey) => {
    if (!seatList.includes(seatKey)) {
      seatList.push(seatKey);
    }
  });

  return {
    activeOrderBySeat,
    seatList,
    maxSeatIdx,
  };
}
