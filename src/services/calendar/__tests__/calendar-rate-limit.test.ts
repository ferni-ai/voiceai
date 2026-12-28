/**
 * Calendar rate limits: per-user sync and credential limits plus one global limit,
 * fixed one-minute windows, counted in the shared platform limiter's memory.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.stubEnv('REDIS_URL', '');

const { checkCalendarRateLimit, getCalendarRateLimitStatus, resetCalendarRateLimits } =
  await import('../utils/rate-limiter.js');

const USER = 'user-test-0101';
const OTHER = 'user-test-0102';

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2030-01-01T00:00:00Z'));
});

afterEach(() => {
  resetCalendarRateLimits(USER);
  resetCalendarRateLimits(OTHER);
  vi.useRealTimers();
});

describe('calendar rate limits', () => {
  it('allows 30 credential calls a minute, then refuses with Retry-After', () => {
    for (let i = 0; i < 30; i++) {
      expect(checkCalendarRateLimit(USER, 'credential').allowed).toBe(true);
    }
    vi.advanceTimersByTime(20_000);
    const refused = checkCalendarRateLimit(USER, 'credential');
    expect(refused.allowed).toBe(false);
    expect(refused.headers['X-RateLimit-Remaining']).toBe('0');
    expect(refused.headers['Retry-After']).toBe('40');
    expect(refused.retryAfterSeconds).toBe(40);
  });

  it('counts each user and each operation on its own', () => {
    for (let i = 0; i < 30; i++) checkCalendarRateLimit(USER, 'credential');
    expect(checkCalendarRateLimit(OTHER, 'credential').allowed).toBe(true);
    const sync = checkCalendarRateLimit(USER, 'sync');
    expect(sync.allowed).toBe(true);
    expect(sync.headers['X-RateLimit-Limit']).toBe('100');
    expect(sync.headers['X-RateLimit-Remaining']).toBe('99');
  });

  it('opens again once the window has passed', () => {
    for (let i = 0; i < 31; i++) checkCalendarRateLimit(USER, 'credential');
    vi.advanceTimersByTime(60_000);
    expect(checkCalendarRateLimit(USER, 'credential').allowed).toBe(true);
  });

  it('reports status without using up a request', () => {
    checkCalendarRateLimit(USER, 'sync');
    checkCalendarRateLimit(USER, 'sync');
    const first = getCalendarRateLimitStatus(USER);
    const second = getCalendarRateLimitStatus(USER);
    expect(first.sync.remaining).toBe(98);
    expect(second.sync.remaining).toBe(98);
    expect(first.credential.remaining).toBe(30);
    expect(first.sync.resetAt.toISOString()).toBe('2030-01-01T00:01:00.000Z');
  });

  it('reset clears a user', () => {
    for (let i = 0; i < 31; i++) checkCalendarRateLimit(USER, 'credential');
    resetCalendarRateLimits(USER);
    expect(checkCalendarRateLimit(USER, 'credential').allowed).toBe(true);
    expect(getCalendarRateLimitStatus(USER).credential.remaining).toBe(29);
  });
});
