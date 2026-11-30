// Simple in-memory rate limiter for auth endpoints
// For production, replace with Redis-backed solution

const attempts = new Map<string, { count: number; resetAt: number }>();

const WINDOW_MS = 15 * 60 * 1000; // 15 minutes
const MAX_ATTEMPTS = 5; // 5 attempts per window

export function checkRateLimit(key: string): { allowed: boolean; remaining: number; resetAt: number } {
  const now = Date.now();
  const record = attempts.get(key);

  // No record or expired window — allow
  if (!record || now > record.resetAt) {
    const resetAt = now + WINDOW_MS;
    attempts.set(key, { count: 1, resetAt });
    return { allowed: true, remaining: MAX_ATTEMPTS - 1, resetAt };
  }

  // Within window — check count
  if (record.count >= MAX_ATTEMPTS) {
    return { allowed: false, remaining: 0, resetAt: record.resetAt };
  }

  // Increment
  const updated = { count: record.count + 1, resetAt: record.resetAt };
  attempts.set(key, updated);
  return { allowed: true, remaining: MAX_ATTEMPTS - updated.count, resetAt: record.resetAt };
}

// Clean up expired entries periodically
setInterval(() => {
  const now = Date.now();
  attempts.forEach((record, key) => {
    if (now > record.resetAt) {
      attempts.delete(key);
    }
  });
}, 60 * 1000);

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
