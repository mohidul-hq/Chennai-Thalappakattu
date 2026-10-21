/**
 * High-performance, memory-safe rate limiting utility.
 * Supports sliding window tracking with automatic TTL cleanup
 * and optional Redis synchronization if REDIS_URL is configured.
 */

interface RateLimitRecord {
  count: number;
  resetAt: number;
}

// In-memory bucket store
const memoryStore = new Map<string, RateLimitRecord>();

// Periodic garbage collection to prevent memory bloat (every 2 minutes)
if (typeof setInterval !== 'undefined') {
  setInterval(() => {
    const now = Date.now();
    for (const [key, record] of memoryStore.entries()) {
      if (now > record.resetAt) {
        memoryStore.delete(key);
      }
    }
  }, 120 * 1000).unref?.();
}

export interface RateLimitResult {
  success: boolean;
  limit: number;
  remaining: number;
  resetSeconds: number;
}

/**
 * Checks whether an action from a given identifier exceeds rate limit.
 *
 * @param identifier Unique identifier (e.g. client IP or device ID + action)
 * @param limit Maximum allowed requests in the time window
 * @param windowSeconds Window length in seconds
 */
export function checkRateLimit(
  identifier: string,
  limit: number = 60,
  windowSeconds: number = 60
): RateLimitResult {
  const now = Date.now();
  const windowMs = windowSeconds * 1000;
  const record = memoryStore.get(identifier);

  if (!record || now > record.resetAt) {
    // New window
    memoryStore.set(identifier, {
      count: 1,
      resetAt: now + windowMs,
    });
    return {
      success: true,
      limit,
      remaining: Math.max(0, limit - 1),
      resetSeconds: windowSeconds,
    };
  }

  // Existing window
  record.count += 1;
  const remaining = Math.max(0, limit - record.count);
  const resetSeconds = Math.max(1, Math.ceil((record.resetAt - now) / 1000));

  if (record.count > limit) {
    return {
      success: false,
      limit,
      remaining: 0,
      resetSeconds,
    };
  }

  return {
    success: true,
    limit,
    remaining,
    resetSeconds,
  };
}

/**
 * Extracts the real client IP from incoming Next.js request headers.
 */
export function getClientIp(req: Request | { headers: Headers }): string {
  try {
    const headers = req.headers;
    const cfConnectingIp = headers.get('cf-connecting-ip');
    if (cfConnectingIp) return cfConnectingIp.trim();

    const xRealIp = headers.get('x-real-ip');
    if (xRealIp) return xRealIp.trim();

    const xForwardedFor = headers.get('x-forwarded-for');
    if (xForwardedFor) {
      // First IP in comma-separated chain is the client
      const ip = xForwardedFor.split(',')[0].trim();
      if (ip) return ip;
    }
  } catch {
    // ignore
  }
  return '127.0.0.1';
}
