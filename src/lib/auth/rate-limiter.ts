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
  check(key: string, maxRequests: number, windowSeconds: number): Promise<RateLimitResult>;
  release(key: string, windowSeconds: number): Promise<void>;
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

  async check(
    key: string,
    maxRequests: number,
    windowSeconds: number
  ): Promise<RateLimitResult> {
    const now = Date.now();
    const record = this.store.get(key);

    if (!record || record.resetAt <= now) {
      return {
        success: true,
        remaining: maxRequests,
        resetInSeconds: windowSeconds,
      };
    }

    const resetInSeconds = Math.max(1, Math.ceil((record.resetAt - now) / 1000));
    if (record.count >= maxRequests) {
      return {
        success: false,
        remaining: 0,
        resetInSeconds,
      };
    }

    return {
      success: true,
      remaining: maxRequests - record.count,
      resetInSeconds,
    };
  }

  async release(key: string, _windowSeconds: number): Promise<void> {
    void _windowSeconds;
    const now = Date.now();
    const record = this.store.get(key);
    if (!record || record.resetAt <= now) {
      return;
    }
    if (record.count <= 1) {
      this.store.delete(key);
    } else {
      record.count -= 1;
    }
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
  private limiters = new Map<string, Ratelimit>();

  constructor(url: string, token: string) {
    this.redis = new Redis({
      url,
      token,
    });
  }

  private getLimiter(maxRequests: number, windowSeconds: number): Ratelimit {
    const cacheKey = `${maxRequests}:${windowSeconds}`;
    let limiter = this.limiters.get(cacheKey);
    if (!limiter) {
      limiter = new Ratelimit({
        redis: this.redis,
        limiter: Ratelimit.slidingWindow(maxRequests, `${windowSeconds} s`),
        analytics: false,
      });
      this.limiters.set(cacheKey, limiter);
    }
    return limiter;
  }

  async limit(
    key: string,
    maxRequests: number,
    windowSeconds: number
  ): Promise<RateLimitResult> {
    try {
      const ratelimit = this.getLimiter(maxRequests, windowSeconds);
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

  async check(
    key: string,
    maxRequests: number,
    windowSeconds: number
  ): Promise<RateLimitResult> {
    try {
      const ratelimit = this.getLimiter(maxRequests, windowSeconds);
      const { remaining, reset } = await ratelimit.getRemaining(key);
      const resetInSeconds =
        reset > 0
          ? Math.max(1, Math.ceil((reset - Date.now()) / 1000))
          : windowSeconds;

      return {
        success: remaining > 0,
        remaining: Math.max(0, remaining),
        resetInSeconds,
      };
    } catch (error) {
      console.error("[RateLimiter Error] Upstash Redis rate-limit check failure:", error);
      // In production, when shared storage is unavailable, FAIL CLOSED
      return {
        success: false,
        remaining: 0,
        resetInSeconds: 60,
        isFailClosed: true,
      };
    }
  }

  async release(key: string, windowSeconds: number): Promise<void> {
    try {
      const currentWindow = Math.floor(Date.now() / (windowSeconds * 1000));
      const windowKey = `@upstash/ratelimit:${key}:${currentWindow}`;
      await this.redis.eval(
        `local v = tonumber(redis.call("GET", KEYS[1]) or "0"); if v > 0 then return redis.call("DECR", KEYS[1]) end; return 0`,
        [windowKey],
        []
      );
    } catch {
      // Best-effort release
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
let cachedUpstashKey: string | null = null;
let cachedUpstashAdapter: UpstashRateLimitAdapter | null = null;

export function clearInMemoryRateLimits(): void {
  inMemoryFallback.clearAll();
}

export function getRateLimitAdapter(): RateLimitAdapter {
  const isProduction = process.env.NODE_ENV === "production";
  const upstashUrl = process.env.UPSTASH_REDIS_REST_URL;
  const upstashToken = process.env.UPSTASH_REDIS_REST_TOKEN;

  if (upstashUrl && upstashToken) {
    const key = `${upstashUrl}|${upstashToken}`;
    if (!cachedUpstashAdapter || cachedUpstashKey !== key) {
      cachedUpstashAdapter = new UpstashRateLimitAdapter(upstashUrl, upstashToken);
      cachedUpstashKey = key;
    }
    return cachedUpstashAdapter;
  }

  if (isProduction) {
    // FAIL CLOSED in production if shared storage is not configured!
    // Never silently fall back to in-memory in production.
    const failClosed = async (): Promise<RateLimitResult> => {
      console.error(
        "[SECURITY ALERT] Production UPSTASH_REDIS_REST_URL/TOKEN not configured. Failing closed."
      );
      return {
        success: false,
        remaining: 0,
        resetInSeconds: 60,
        isFailClosed: true,
      };
    };
    return {
      limit: failClosed,
      check: failClosed,
      release: async () => {},
      reset: async () => {},
    };
  }

  // Development and test mode fallback
  return inMemoryFallback;
}

/**
 * High-level rate limiter helper for authentication and abuse-sensitive workflows.
 */
export type AuthRateLimitType =
  | "login"
  | "login-ip"
  | "register"
  | "forgot-password"
  | "reset-password"
  | "verify-email"
  | "resend-verification"
  | "booking-create"
  | "booking-lookup"
  | "retry-email-booking"
  | "retry-email-user"
  | "payment-init"
  | "payment-verify"
  | "scanner-scan"
  | "scanner-failed-lookup"
  | "banner-upload"
  | "banner-upload-ip";

export const AUTH_RATE_LIMIT_RULES: Record<
  AuthRateLimitType,
  { maxRequests: number; windowSeconds: number }
> = {
  login: { maxRequests: 5, windowSeconds: 300 }, // 5 attempts per 5 minutes per IP+email
  "login-ip": { maxRequests: 25, windowSeconds: 900 }, // 25 failed attempts per 15 minutes per IP
  register: { maxRequests: 5, windowSeconds: 3600 }, // 5 registrations per 1 hour
  "forgot-password": { maxRequests: 3, windowSeconds: 900 }, // 3 requests per 15 minutes
  "reset-password": { maxRequests: 5, windowSeconds: 900 }, // 5 attempts per 15 minutes
  "verify-email": { maxRequests: 15, windowSeconds: 900 }, // 15 verification probes per 15 minutes per IP
  "resend-verification": { maxRequests: 3, windowSeconds: 600 }, // 3 verification email resends per 10 minutes
  "booking-create": { maxRequests: 15, windowSeconds: 300 }, // 15 bookings per 5 minutes
  "booking-lookup": { maxRequests: 10, windowSeconds: 600 }, // 10 lookup requests per 10 minutes
  "retry-email-booking": { maxRequests: 3, windowSeconds: 900 }, // 3 retries per 15 minutes per user+booking
  "retry-email-user": { maxRequests: 10, windowSeconds: 900 }, // 10 retries per 15 minutes per user across all bookings
  "payment-init": { maxRequests: 10, windowSeconds: 300 }, // 10 payment initializations per 5 minutes
  "payment-verify": { maxRequests: 25, windowSeconds: 300 }, // 25 verification checks per 5 minutes
  "scanner-scan": { maxRequests: 120, windowSeconds: 60 }, // 120 scans per minute per authenticated scanner
  "scanner-failed-lookup": { maxRequests: 15, windowSeconds: 300 }, // 15 invalid/not-found lookups per 5 minutes per scanner
  "banner-upload": { maxRequests: 10, windowSeconds: 900 }, // 10 banner uploads per 15 minutes per organizer
  "banner-upload-ip": { maxRequests: 30, windowSeconds: 900 }, // 30 banner uploads per 15 minutes per IP across organizer accounts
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

export async function checkAuthRateLimit(
  type: AuthRateLimitType,
  identifier: string,
  adapterOverride?: RateLimitAdapter
): Promise<RateLimitResult> {
  const adapter = adapterOverride || getRateLimitAdapter();
  const rule = AUTH_RATE_LIMIT_RULES[type];
  const rateLimitKey = `auth:${type}:${identifier}`;

  return adapter.check(rateLimitKey, rule.maxRequests, rule.windowSeconds);
}

export async function releaseAuthRateLimit(
  type: AuthRateLimitType,
  identifier: string,
  adapterOverride?: RateLimitAdapter
): Promise<void> {
  const adapter = adapterOverride || getRateLimitAdapter();
  const rule = AUTH_RATE_LIMIT_RULES[type];
  const rateLimitKey = `auth:${type}:${identifier}`;

  return adapter.release(rateLimitKey, rule.windowSeconds);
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
