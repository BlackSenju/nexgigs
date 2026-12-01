// In-memory rate limiting, per server instance. It bounds bursts on one
// instance; limits that must hold across instances (sign-in, checkout) use
// the database-backed limiter in lib/request-limits.ts, which falls back to
// this when the database can't be reached.

/**
 * A fixed-window limiter with its own budget, for non-auth uses such as
 * paid third-party lookups. In-memory and per server instance, so it bounds
 * bursts rather than guaranteeing a global limit. Returns true when allowed.
 */
export function createRateLimiter({ windowMs, max }: { windowMs: number; max: number }) {
  const hits = new Map<string, { count: number; resetAt: number }>();
  return function allow(key: string): boolean {
    const now = Date.now();
    const record = hits.get(key);
    if (!record || now > record.resetAt) {
      if (hits.size >= 10_000) {
        hits.forEach((r, k) => { if (now > r.resetAt) hits.delete(k); });
      }
      hits.set(key, { count: 1, resetAt: now + windowMs });
      return true;
    }
    if (record.count >= max) return false;
    hits.set(key, { count: record.count + 1, resetAt: record.resetAt });
    return true;
  };
}
