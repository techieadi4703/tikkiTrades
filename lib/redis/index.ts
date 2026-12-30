import Redis from 'ioredis';

const globalForRedis = globalThis as unknown as { redis?: Redis };

/** Connects on first command. When Redis is down, commands fail fast and callers fall back. */
const redisClient = (globalForRedis.redis ??= new Redis(process.env.REDIS_URL || 'redis://localhost:6379', {
  lazyConnect: true,
  maxRetriesPerRequest: 1,
  commandTimeout: 1_000,
  retryStrategy: (times) => Math.min(times * 200, 5_000),
}));

if (redisClient.listenerCount('error') === 0) {
  redisClient.on('error', (err) => console.error('Redis client error:', err.message));
}

export async function fetchWithCache<T>(key: string, fetchFn: () => Promise<T>, ttlSeconds = 300): Promise<T> {
  try {
    const cached = await redisClient.get(key);
    if (cached) return JSON.parse(cached) as T;
  } catch (error) {
    console.error(`Redis GET error for key ${key}:`, (error as Error).message);
  }

  const fresh = await fetchFn();
  // A failed lookup is not cached, otherwise one bad minute could last all day.
  if (fresh === null || fresh === undefined) return fresh;

  try {
    await redisClient.setex(key, ttlSeconds, JSON.stringify(fresh));
  } catch (error) {
    console.error(`Redis SET error for key ${key}:`, (error as Error).message);
  }
  return fresh;
}

export default redisClient;
