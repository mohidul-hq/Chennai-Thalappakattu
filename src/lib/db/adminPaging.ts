export type KeysetCursor = {
  createdAt: number;
  id: string;
};

export function buildKeysetQuery(
  outletId: string,
  cursor: KeysetCursor | null,
  extra: Record<string, unknown> = {},
): Record<string, unknown> {
  const query: Record<string, unknown> = { outletId, ...extra };
  if (cursor) {
    query.$or = [
      { createdAt: { $lt: cursor.createdAt } },
      { createdAt: cursor.createdAt, id: { $lt: cursor.id } },
    ];
  }
  return query;
}

export function boundedPageSize(requested?: number, maximum = 100): number {
  const value = Number(requested) || 25;
  return Math.max(1, Math.min(maximum, value));
}
