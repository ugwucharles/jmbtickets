import { Redis } from "@upstash/redis";
import { Ratelimit } from "@upstash/ratelimit";

export interface RateLimitResult {
  success: boolean;
  remaining: number;
  resetInSeconds: number;
  isFailClosed?: boolean;
}

export interface RateLimitAdapter {
  limit(key: string, maxRequests: number, windowSeconds: number): Promise<RateLimitResult>;
  reset(key: string): Promise<void>;
}

/**
 * ==============================================================================
 * IN-MEMORY ADAPTER (Local Development & Testing Only)
 * ==============================================================================
 */
interface MemoryRecord {
  count: number;
  resetAt: number;
}

export class InMemoryRateLimitAdapter implements RateLimitAdapter {
  private store = new Map<string, MemoryRecord>();

  async limit(
    key: string,
    maxRequests: number,
    windowSeconds: number
  ): Promise<RateLimitResult> {
    const now = Date.now();
    const windowMs = windowSeconds * 1000;

    const record = this.store.get(key);

    if (!record || record.resetAt <= now) {
      this.store.set(key, {
        count: 1,
        resetAt: now + windowMs,
      });
      return {
        success: true,
        remaining: maxRequests - 1,
        resetInSeconds: windowSeconds,
      };
    }

    if (record.count >= maxRequests) {
      const resetInSeconds = Math.max(1, Math.ceil((record.resetAt - now) / 1000));
      return {
        success: false,
        remaining: 0,
        resetInSeconds,
      };
    }

    record.count += 1;
    const resetInSeconds = Math.max(1, Math.ceil((record.resetAt - now) / 1000));
    return {
      success: true,
      remaining: maxRequests - record.count,
      resetInSeconds,
    };
  }

  async reset(key: string): Promise<void> {
    this.store.delete(key);
  }

  clearAll(): void {
    this.store.clear();
  }
}

/**
 * ==============================================================================
 * UPSTASH REDIS ADAPTER (Production Shared-Storage)
 * ==============================================================================
 */
export class UpstashRateLimitAdapter implements RateLimitAdapter {
  private redis: Redis;

  constructor(url: string, token: string) {
    this.redis = new Redis({
      url,
      token,
    });
  }

  async limit(
    key: string,
    maxRequests: number,
    windowSeconds: number
  ): Promise<RateLimitResult> {
    try {
      const ratelimit = new Ratelimit({
        redis: this.redis,
        limiter: Ratelimit.slidingWindow(maxRequests, `${windowSeconds} s`),
        analytics: false,
      });

      const { success, remaining, reset } = await ratelimit.limit(key);
      const resetInSeconds = Math.max(1, Math.ceil((reset - Date.now()) / 1000));

      return {
        success,
        remaining,
        resetInSeconds,
      };
    } catch (error) {
      console.error("[RateLimiter Error] Upstash Redis rate-limit failure:", error);
      // In production, when shared storage is unavailable, FAIL CLOSED
      return {
        success: false,
        remaining: 0,
        resetInSeconds: 60,
        isFailClosed: true,
      };
    }
  }

  async reset(key: string): Promise<void> {
    try {
      await this.redis.del(`@upstash/ratelimit:${key}`);
    } catch {
      // Best-effort cleanup
    }
  }
}

/**
 * ==============================================================================
 * ADAPTER RESOLVER & FAIL-CLOSED ENFORCEMENT
 * ==============================================================================
 */
const inMemoryFallback = new InMemoryRateLimitAdapter();

export function getRateLimitAdapter(): RateLimitAdapter {
  const isProduction = process.env.NODE_ENV === "production";
  const upstashUrl = process.env.UPSTASH_REDIS_REST_URL;
  const upstashToken = process.env.UPSTASH_REDIS_REST_TOKEN;

  if (upstashUrl && upstashToken) {
    return new UpstashRateLimitAdapter(upstashUrl, upstashToken);
  }

  if (isProduction) {
    // FAIL CLOSED in production if shared storage is not configured!
    // Never silently fall back to in-memory in production.
    return {
      limit: async () => {
        console.error(
          "[SECURITY ALERT] Production UPSTASH_REDIS_REST_URL/TOKEN not configured. Failing closed."
        );
        return {
          success: false,
          remaining: 0,
          resetInSeconds: 60,
          isFailClosed: true,
        };
      },
      reset: async () => {},
    };
  }

  // Development and test mode fallback
  return inMemoryFallback;
}

/**
 * High-level rate limiter helper for authentication workflows.
 */
export type AuthRateLimitType =
  | "login"
  | "register"
  | "forgot-password"
  | "reset-password";

export const AUTH_RATE_LIMIT_RULES: Record<
  AuthRateLimitType,
  { maxRequests: number; windowSeconds: number }
> = {
  login: { maxRequests: 5, windowSeconds: 300 }, // 5 attempts per 5 minutes
  register: { maxRequests: 5, windowSeconds: 3600 }, // 5 registrations per 1 hour
  "forgot-password": { maxRequests: 3, windowSeconds: 900 }, // 3 requests per 15 minutes
  "reset-password": { maxRequests: 5, windowSeconds: 900 }, // 5 attempts per 15 minutes
};

export async function rateLimitAuth(
  type: AuthRateLimitType,
  identifier: string,
  adapterOverride?: RateLimitAdapter
): Promise<RateLimitResult> {
  const adapter = adapterOverride || getRateLimitAdapter();
  const rule = AUTH_RATE_LIMIT_RULES[type];
  const rateLimitKey = `auth:${type}:${identifier}`;

  return adapter.limit(rateLimitKey, rule.maxRequests, rule.windowSeconds);
}

export async function resetAuthRateLimit(
  type: AuthRateLimitType,
  identifier: string,
  adapterOverride?: RateLimitAdapter
): Promise<void> {
  const adapter = adapterOverride || getRateLimitAdapter();
  const rateLimitKey = `auth:${type}:${identifier}`;
  return adapter.reset(rateLimitKey);
}
