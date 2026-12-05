import { prisma } from "@/lib/prisma";
import Redis from "ioredis";

let redisClient: Redis | null = null;

function getRedisClient(): Redis | null {
  const redisUrl = process.env.REDIS_URL;
  if (!redisUrl) return null;

  if (redisClient) return redisClient;

  try {
    redisClient = new Redis(redisUrl, {
      maxRetriesPerRequest: 1,
      connectTimeout: 1000, // Fail fast if Redis is down
    });
    redisClient.on("error", (err) => {
      console.error("[rate-limit] Redis connection error:", err);
    });
    return redisClient;
  } catch (err) {
    console.error("[rate-limit] Failed to initialize Redis client:", err);
    return null;
  }
}

export type RateLimitResult = {
  success: boolean;
  limit: number;
  remaining: number;
};

/**
 * Fixed-window rate limiter.
 *
 * 1. Redis (atomic MULTI: INCR + EXPIRE NX)      — preferred
 * 2. PostgreSQL (single atomic upsert)           — fallback if no Redis
 * 3. In-memory Map                              — last resort, per instance
 *
 * The `RateLimit` table is created by a Prisma migration (not at runtime), so
 * this no longer issues DDL and no longer performs a full-table scan on every
 * request.
 */
export async function rateLimit(
  key: string,
  limit: number,
  windowMs: number,
): Promise<RateLimitResult> {
  const windowSeconds = Math.max(1, Math.ceil(windowMs / 1000));

  // 1. Redis first if REDIS_URL is configured
  const redis = getRedisClient();
  if (redis) {
    try {
      // Atomic: INCR returns the new count, EXPIRE NX sets the window only on
      // the first hit, so two concurrent first requests cannot race the TTL.
      const results = await redis
        .multi()
        .incr(key)
        .expire(key, windowSeconds, "NX")
        .exec();

      const incrError = results?.[0]?.[0];
      const count = Number(results?.[0]?.[1] ?? 0);
      if (incrError) throw incrError;

      if (count > 0) {
        return {
          success: count <= limit,
          limit,
          remaining: Math.max(0, limit - count),
        };
      }
    } catch (err) {
      console.error(
        "[rate-limit] Redis rate limiting failed, falling back to DB:",
        err,
      );
    }
  }

  // 2. Fallback to PostgreSQL rate limiting (atomic upsert + returning).
  // An expired window resets to 1 in the same statement, so no prune scan is
  // needed to keep counting windows correct.
  const now = new Date();
  const expireAt = new Date(now.getTime() + windowMs);

  try {
    const result = await prisma.$queryRawUnsafe<Array<{ points: number }>>(
      `INSERT INTO "RateLimit" ("key", "points", "expireAt")
       VALUES ($1, 1, $2)
       ON CONFLICT ("key") DO UPDATE SET
         "points" = CASE
           WHEN "RateLimit"."expireAt" <= $3 THEN 1
           ELSE "RateLimit"."points" + 1
         END,
         "expireAt" = CASE
           WHEN "RateLimit"."expireAt" <= $3 THEN $2
           ELSE "RateLimit"."expireAt"
         END
       RETURNING "points"`,
      key,
      expireAt,
      now,
    );

    const points = result[0]?.points ?? 1;
    return {
      success: points <= limit,
      limit,
      remaining: Math.max(0, limit - points),
    };
  } catch (err) {
    console.error(
      "[rate-limit] PostgreSQL rate limiting failed, falling back to in-memory:",
      err,
    );
    return inMemoryRateLimit(key, limit, windowMs);
  }
}

// 3. Fallback to in-memory cache (per instance)
const memoryCache = new Map<string, { points: number; expireAt: number }>();

function inMemoryRateLimit(
  key: string,
  limit: number,
  windowMs: number,
): RateLimitResult {
  const now = Date.now();

  // Clean expired items
  for (const [k, v] of memoryCache.entries()) {
    if (v.expireAt < now) {
      memoryCache.delete(k);
    }
  }

  const cached = memoryCache.get(key);
  if (cached) {
    cached.points += 1;
    return {
      success: cached.points <= limit,
      limit,
      remaining: Math.max(0, limit - cached.points),
    };
  }

  memoryCache.set(key, { points: 1, expireAt: now + windowMs });
  return {
    success: true,
    limit,
    remaining: limit - 1,
  };
}
