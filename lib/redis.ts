import { Redis } from "@upstash/redis";

export const redis = new Redis({
  url: process.env.UPSTASH_REDIS_REST_URL!,
  token: process.env.UPSTASH_REDIS_REST_TOKEN!,
});

const LOCK_TTL_MS = 10_000; // 10 seconds max hold

/**
 * Acquire a distributed lock. Returns true if acquired, false if already held.
 * Uses SET NX EX (atomic set-if-not-exists with expiry).
 */
export async function acquireLock(key: string, token: string): Promise<boolean> {
  const result = await redis.set(key, token, {
    nx: true,
    px: LOCK_TTL_MS,
  });
  return result === "OK";
}

/**
 * Release a lock only if we own it (compare-and-delete via Lua script).
 * This prevents accidentally releasing another request's lock.
 */
export async function releaseLock(key: string, token: string): Promise<void> {
  // Lua script: atomically check token and delete
  const script = `
    if redis.call("get", KEYS[1]) == ARGV[1] then
      return redis.call("del", KEYS[1])
    else
      return 0
    end
  `;
  await redis.eval(script, [key], [token]);
}

export function inventoryLockKey(productId: string, warehouseId: string): string {
  return `lock:inventory:${productId}:${warehouseId}`;
}

export function idempotencyKey(key: string): string {
  return `idem:${key}`;
}
