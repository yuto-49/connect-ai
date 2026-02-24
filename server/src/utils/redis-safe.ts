import { redisClient } from '../lib/redis.js';

export async function redisGetOrFallback<T>(
  key: string,
  fallback: () => Promise<T>,
  options?: { parseFn?: (raw: string) => T; onHit?: () => void; onMiss?: () => void },
): Promise<T> {
  try {
    const cached = await redisClient.get(key);
    if (cached) {
      options?.onHit?.();
      return options?.parseFn ? options.parseFn(cached) : (JSON.parse(cached) as T);
    }
  } catch (err) {
    console.warn({ err, key }, 'Redis read failed, falling through to Postgres');
  }

  options?.onMiss?.();

  return fallback();
}

export async function redisSetSafe(
  key: string,
  value: string,
  ttlSeconds: number,
): Promise<void> {
  try {
    await redisClient.set(key, value, { EX: ttlSeconds });
  } catch (err) {
    console.warn({ err, key }, 'Redis write failed, continuing without cache');
  }
}

export async function redisDelSafe(key: string): Promise<void> {
  try {
    await redisClient.del(key);
  } catch (err) {
    console.warn({ err, key }, 'Redis delete failed, continuing');
  }
}
