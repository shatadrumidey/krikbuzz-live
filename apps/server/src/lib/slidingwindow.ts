import { randomUUID } from "node:crypto";
import { redis } from "./redis.js";

// Redis keeps the clock so two servers cannot disagree about "10 seconds ago".
const SCRIPT = `
local limit = tonumber(ARGV[1])
local window = tonumber(ARGV[2])
local t = redis.call('TIME')
local now = t[1] * 1000 + math.floor(t[2] / 1000)
redis.call('ZREMRANGEBYSCORE', KEYS[1], 0, now - window)
if redis.call('ZCARD', KEYS[1]) >= limit then
  local oldest = redis.call('ZRANGE', KEYS[1], 0, 0, 'WITHSCORES')
  return {0, tonumber(oldest[2]) + window - now}
end
redis.call('ZADD', KEYS[1], now, ARGV[3])
redis.call('PEXPIRE', KEYS[1], window)
return {1, 0}`;

export type WindowResult = { allowed: boolean; retryAfterMs: number };

const local = new Map<string, number[]>();

/** Used only if Redis is unreachable: each server then limits on its own. */
function localWindow(key: string, limit: number, windowMs: number): WindowResult {
  const now = Date.now();
  const hits = (local.get(key) ?? []).filter((t) => t > now - windowMs);
  if (hits.length >= limit) { local.set(key, hits); return { allowed: false, retryAfterMs: hits[0]! + windowMs - now }; }
  hits.push(now);
  local.set(key, hits);
  return { allowed: true, retryAfterMs: 0 };
}

export async function slidingWindow(key: string, limit: number, windowMs: number): Promise<WindowResult> {
  try {
    const [ok, retry] = (await redis.eval(SCRIPT, 1, key, limit, windowMs, randomUUID())) as [number, number];
    return { allowed: ok === 1, retryAfterMs: Math.max(0, retry) };
  } catch {
    return localWindow(key, limit, windowMs);
  }
}
