import redis from '@/lib/redis';

const memory = new Map<string, { count: number; resetAt: number }>();

function memoryHit(key: string, windowSeconds: number) {
  const now = Date.now();
  if (memory.size > 10_000) for (const [k, v] of memory) if (v.resetAt <= now) memory.delete(k);
  const entry = memory.get(key);
  if (!entry || entry.resetAt <= now) {
    memory.set(key, { count: 1, resetAt: now + windowSeconds * 1000 });
    return 1;
  }
  return ++entry.count;
}

/**
 * Fixed-window limiter. Server actions post to page URLs, so the Express limiter on /api
 * never sees them. Falls back to per-process counting when Redis is down.
 */
export async function allowRequest(name: string, id: string, limit: number, windowSeconds: number): Promise<boolean> {
  const key = `rl:${name}:${id}`;
  let count: number;
  try {
    count = (await redis.eval(
      "local c = redis.call('INCR', KEYS[1]) if c == 1 then redis.call('EXPIRE', KEYS[1], ARGV[1]) end return c",
      1, key, windowSeconds,
    )) as number;
  } catch {
    count = memoryHit(key, windowSeconds);
  }
  return count <= limit;
}
