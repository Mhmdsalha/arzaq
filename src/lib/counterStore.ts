import { redis } from "@/lib/redis";

type MemoryCounter = {
  count: number;
  expiresAt: number;
};

export type CounterValue = {
  count: number;
  ttlSeconds: number;
};

const MAX_MEMORY_COUNTERS = 10_000;
const memoryCounters = new Map<string, MemoryCounter>();

/**
 * Adds one to a counter that resets after `windowSeconds`.
 * Uses Redis when it is available. Without it, limits still apply through a
 * per-instance memory counter instead of being switched off.
 */
export async function incrementCounter(key: string, windowSeconds: number): Promise<CounterValue> {
  if (redis) {
    try {
      const count = await redis.incr(key);
      let ttl = count === 1 ? -1 : await redis.ttl(key);

      if (ttl < 0) {
        await redis.expire(key, windowSeconds);
        ttl = windowSeconds;
      }

      return { count, ttlSeconds: ttl };
    } catch (error) {
      console.error("Redis counter failed, using the in-memory fallback", error);
    }
  }

  return incrementMemoryCounter(key, windowSeconds);
}

export async function clearCounters(...keys: string[]): Promise<void> {
  for (const key of keys) {
    memoryCounters.delete(key);
  }

  if (redis && keys.length > 0) {
    await redis.del(...keys).catch((error: unknown) => {
      console.error("Failed to clear counters", error);
    });
  }
}

function incrementMemoryCounter(key: string, windowSeconds: number): CounterValue {
  const now = Date.now();
  const current = memoryCounters.get(key);

  if (current && current.expiresAt > now) {
    current.count += 1;

    return {
      count: current.count,
      ttlSeconds: Math.max(Math.ceil((current.expiresAt - now) / 1000), 1),
    };
  }

  if (memoryCounters.size >= MAX_MEMORY_COUNTERS) {
    pruneMemoryCounters(now);
  }

  memoryCounters.set(key, { count: 1, expiresAt: now + windowSeconds * 1000 });

  return { count: 1, ttlSeconds: windowSeconds };
}

function pruneMemoryCounters(now: number) {
  for (const [key, counter] of memoryCounters) {
    if (counter.expiresAt <= now) {
      memoryCounters.delete(key);
    }
  }

  // Still full: drop the oldest entries, Map keeps insertion order.
  for (const key of memoryCounters.keys()) {
    if (memoryCounters.size < MAX_MEMORY_COUNTERS) {
      break;
    }

    memoryCounters.delete(key);
  }
}
