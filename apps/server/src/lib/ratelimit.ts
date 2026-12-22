import { redis } from "./redis.js";

/** Fixed-window counter. Fails open if Redis is down: auth must keep working. */
export async function hit(key: string, windowSec: number): Promise<{ count: number; retryAfter: number }> {
  try {
    const count = await redis.incr(key);
    if (count === 1) await redis.expire(key, windowSec);
    const ttl = count === 1 ? windowSec : await redis.ttl(key);
    return { count, retryAfter: Math.max(1, ttl) };
  } catch {
    return { count: 0, retryAfter: 1 };
  }
}

export async function peek(key: string): Promise<{ count: number; retryAfter: number }> {
  try {
    const [v, ttl] = await Promise.all([redis.get(key), redis.ttl(key)]);
    return { count: Number(v ?? 0), retryAfter: Math.max(1, ttl) };
  } catch {
    return { count: 0, retryAfter: 1 };
  }
}

export async function clear(key: string): Promise<void> {
  try { await redis.del(key); } catch { /* ignore */ }
}
