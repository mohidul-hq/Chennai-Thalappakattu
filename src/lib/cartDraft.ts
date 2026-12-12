export function normalizeCartTable(table: string): string {
  return String(table || '')
    .trim()
    .replace(/^(?:table|tbl)\s*[-_:]*\s*/i, '')
    .replace(/^t\s*[-_:]*\s*/i, '')
    .trim()
    .toUpperCase();
}

export function normalizeCartSeat(seat: string): string | null {
  const value = String(seat || '').trim().toUpperCase();
  return /^TT\d+$/.test(value) ? value : null;
}

export function getCartDraftKey(
  orderType: 'Dine-In' | 'Takeaway',
  table: string,
  seat?: string,
): string {
  if (orderType === 'Takeaway') return 'Takeaway';
  const tableKey = normalizeCartTable(table) || '1';
  const seatKey = normalizeCartSeat(seat || '');
  return seatKey ? `T${tableKey}::${seatKey}` : `T${tableKey}`;
}

