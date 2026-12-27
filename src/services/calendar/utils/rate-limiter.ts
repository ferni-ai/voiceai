/**
 * Calendar API Rate Limiter
 *
 * Prevents abuse of calendar provider APIs with per-user and global limits.
 *
 * Limits:
 * - Per-user: 100 requests/minute for sync operations
 * - Per-user: 30 requests/minute for credential operations
 * - Global: 1000 requests/minute across all users
 *
 * @module calendar/utils/rate-limiter
 */

import { getLogger } from '../../../utils/safe-logger.js';
import { rateLimiter } from '../../platform/rate-limiter.js';

const log = getLogger();

// ============================================================================
// FIXED-WINDOW LIMIT PER KEY (counts live in the shared platform limiter)
// ============================================================================

interface RateLimitConfig {
  /** Max requests allowed in window */
  maxRequests: number;
  /** Time window in milliseconds */
  windowMs: number;
  /** Key prefix for namespacing */
  prefix: string;
}

interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  resetAt: number;
  retryAfterMs?: number;
}

class CalendarLimit {
  constructor(private readonly config: RateLimitConfig) {}

  private fullKey(key: string): string {
    return `${this.config.prefix}:${key}`;
  }

  /** Check if a request is allowed and count it if so. */
  check(key: string): RateLimitResult {
    const { maxRequests, windowMs } = this.config;
    const result = rateLimiter.checkSync(this.fullKey(key), maxRequests, windowMs);
    if (result.allowed) return result;
    return { ...result, remaining: 0, retryAfterMs: result.resetAt - Date.now() };
  }

  /** Current status without counting a request. */
  status(key: string): { remaining: number; resetAt: number } {
    const { maxRequests, windowMs } = this.config;
    const { remaining, resetAt } = rateLimiter.peekSync(this.fullKey(key), maxRequests, windowMs);
    return { remaining, resetAt };
  }

  /** Reset the limit for a key. */
  reset(key: string): void {
    rateLimiter.resetSync(this.fullKey(key));
  }
}

// ============================================================================
// CALENDAR-SPECIFIC RATE LIMITERS
// ============================================================================

/** Rate limiter for sync operations (100/min per user) */
export const syncLimiter = new CalendarLimit({
  prefix: 'calendar:sync',
  maxRequests: 100,
  windowMs: 60 * 1000, // 1 minute
});

/** Rate limiter for credential operations (30/min per user) */
export const credentialLimiter = new CalendarLimit({
  prefix: 'calendar:credentials',
  maxRequests: 30,
  windowMs: 60 * 1000, // 1 minute
});

/** Global rate limiter (1000/min across all users) */
export const globalLimiter = new CalendarLimit({
  prefix: 'calendar:global',
  maxRequests: 1000,
  windowMs: 60 * 1000, // 1 minute
});

// ============================================================================
// MIDDLEWARE HELPERS
// ============================================================================

/**
 * Check rate limit for a calendar operation
 * Returns headers to set on response
 */
export function checkCalendarRateLimit(
  userId: string,
  operation: 'sync' | 'credential'
): {
  allowed: boolean;
  headers: Record<string, string>;
  retryAfterSeconds?: number;
} {
  // Check global limit first
  const globalResult = globalLimiter.check('all');
  if (!globalResult.allowed) {
    log.warn({ userId, operation }, 'Global calendar rate limit exceeded');
    return {
      allowed: false,
      headers: {
        'X-RateLimit-Limit': '1000',
        'X-RateLimit-Remaining': '0',
        'X-RateLimit-Reset': String(Math.ceil(globalResult.resetAt / 1000)),
        'Retry-After': String(Math.ceil((globalResult.retryAfterMs || 0) / 1000)),
      },
      retryAfterSeconds: Math.ceil((globalResult.retryAfterMs || 0) / 1000),
    };
  }

  // Check user-specific limit
  const limiter = operation === 'sync' ? syncLimiter : credentialLimiter;
  const maxRequests = operation === 'sync' ? 100 : 30;
  const result = limiter.check(userId);

  if (!result.allowed) {
    log.warn({ userId, operation }, 'User calendar rate limit exceeded');
  }

  return {
    allowed: result.allowed,
    headers: {
      'X-RateLimit-Limit': String(maxRequests),
      'X-RateLimit-Remaining': String(result.remaining),
      'X-RateLimit-Reset': String(Math.ceil(result.resetAt / 1000)),
      ...(result.retryAfterMs && {
        'Retry-After': String(Math.ceil(result.retryAfterMs / 1000)),
      }),
    },
    retryAfterSeconds: result.retryAfterMs ? Math.ceil(result.retryAfterMs / 1000) : undefined,
  };
}

/**
 * Get rate limit status for a user
 */
export function getCalendarRateLimitStatus(userId: string): {
  sync: { remaining: number; resetAt: Date };
  credential: { remaining: number; resetAt: Date };
  global: { remaining: number; resetAt: Date };
} {
  const syncStatus = syncLimiter.status(userId);
  const credentialStatus = credentialLimiter.status(userId);
  const globalStatus = globalLimiter.status('all');

  return {
    sync: {
      remaining: syncStatus.remaining,
      resetAt: new Date(syncStatus.resetAt),
    },
    credential: {
      remaining: credentialStatus.remaining,
      resetAt: new Date(credentialStatus.resetAt),
    },
    global: {
      remaining: globalStatus.remaining,
      resetAt: new Date(globalStatus.resetAt),
    },
  };
}

/**
 * Reset rate limits for a user (admin operation)
 */
export function resetCalendarRateLimits(userId: string): void {
  syncLimiter.reset(userId);
  credentialLimiter.reset(userId);
  log.info({ userId }, 'Reset calendar rate limits');
}

export default {
  syncLimiter,
  credentialLimiter,
  globalLimiter,
  checkCalendarRateLimit,
  getCalendarRateLimitStatus,
  resetCalendarRateLimits,
};
