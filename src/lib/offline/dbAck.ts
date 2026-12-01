/**
 * 
 * update
 * Pure client-side database acknowledgment and timeout helpers.
 * Safe for both public customer routes and authenticated admin routes (no side effects).
 */

export async function withDbTimeout<T>(promise: Promise<T>, timeoutMs = 12000): Promise<T> {
  return await Promise.race([
    promise,
    new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error('Database request timeout')), timeoutMs)
    ),
  ]);
}

export function assertDbPersisted<T extends { success?: boolean; dbPersisted?: boolean; error?: string }>(
  res: T | null | undefined,
  fallbackMsg = 'Database persistence was not acknowledged by the server'
): T {
  if (!res || !res.success || res.dbPersisted !== true) {
    throw new Error(res?.error || fallbackMsg);
  }
  return res;
}
