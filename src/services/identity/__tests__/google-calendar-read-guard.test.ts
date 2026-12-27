import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const logs = vi.hoisted(() => ({ warn: vi.fn(), info: vi.fn(), error: vi.fn(), debug: vi.fn() }));
vi.mock('../../../utils/safe-logger.js', () => ({
  createLogger: () => logs,
  getLogger: () => logs,
}));

import {
  createReadGuard,
  GoogleCalendarUnavailableError,
  logGoogleFallback,
  MAX_ATTEMPTS,
  retryAfterMs,
  withGoogleReadStatus,
  type ReadGuardDeps,
} from '../google-calendar-read-guard.js';
import { getRateLimiter } from '../../../tools/rate-limiter.js';
import { getEvents } from '../google-calendar-oauth.js';

interface Reply {
  status: number;
  body?: unknown;
  retryAfter?: string;
}

/** A guard on a fake clock: `replies` are what Google answers, in order (the last repeats). */
function harness(replies: Reply[], opts: { acquire?: () => boolean } = {}) {
  let clock = 1_000_000;
  const sleeps: number[] = [];
  const fetch = vi.fn(async () => {
    const r = (replies.length > 1 ? replies.shift() : undefined) ?? replies[0];
    const text = typeof r.body === 'string' ? r.body : JSON.stringify(r.body ?? {});
    return {
      ok: r.status >= 200 && r.status < 300,
      status: r.status,
      retryAfter: r.retryAfter ?? null,
      body: async () => text,
      json: async () => r.body ?? {},
    };
  });
  const deps: ReadGuardDeps = {
    fetch,
    sleep: async (ms) => {
      sleeps.push(ms);
      clock += ms;
    },
    now: () => clock,
    tryAcquire: opts.acquire ?? (() => true),
    random: () => 0.5,
  };
  const guard = createReadGuard(deps);
  const read = () =>
    guard.getJson<{ items?: unknown[] }>('https://example.test/e', 't', 'get events');
  return { guard, fetch, sleeps, read, advance: (ms: number) => (clock += ms) };
}

const LIMITED: Reply = { status: 429 };
const EMPTY_DAY: Reply = { status: 200, body: { items: [] } };

beforeEach(() => {
  logs.warn.mockClear();
  logs.info.mockClear();
  logs.error.mockClear();
});

describe('bounded retry', () => {
  it('stops after MAX_ATTEMPTS when Google keeps refusing, then throws unavailable', async () => {
    const h = harness([LIMITED]);
    await expect(h.read()).rejects.toMatchObject({ reason: 'rate_limited' });
    expect(h.fetch).toHaveBeenCalledTimes(MAX_ATTEMPTS);
    expect(h.sleeps).toHaveLength(MAX_ATTEMPTS - 1);
  });

  it('waits what Retry-After says, then reads', async () => {
    const h = harness([
      { status: 429, retryAfter: '2' },
      { status: 200, body: { items: [1] } },
    ]);
    await expect(h.read()).resolves.toEqual({ items: [1] });
    expect(h.sleeps).toEqual([2000]);
  });

  it('does not wait out a Retry-After longer than the cap: the breaker takes it', async () => {
    const h = harness([{ status: 429, retryAfter: '120' }]);
    const err = await h.read().catch((e: unknown) => e);
    expect(err).toBeInstanceOf(GoogleCalendarUnavailableError);
    expect(h.fetch).toHaveBeenCalledTimes(1);
    expect(h.sleeps).toEqual([]);
    expect((err as GoogleCalendarUnavailableError).retryAfterMs).toBe(120_000);
  });

  it('retries a 403 that names a rate limit, but not a plain 403', async () => {
    const quota = harness([{ status: 403, body: '{"reason":"userRateLimitExceeded"}' }]);
    await expect(quota.read()).rejects.toBeInstanceOf(GoogleCalendarUnavailableError);
    expect(quota.fetch).toHaveBeenCalledTimes(MAX_ATTEMPTS);

    const denied = harness([{ status: 403, body: 'forbidden' }]);
    const err = await denied.read().catch((e: unknown) => e);
    expect(err).not.toBeInstanceOf(GoogleCalendarUnavailableError);
    expect(String(err)).toContain('Failed to get events: forbidden');
    expect(denied.fetch).toHaveBeenCalledTimes(1);
  });
});

describe('circuit breaker', () => {
  it('opens after the retries run out: later reads never reach Google', async () => {
    const h = harness([LIMITED]);
    await h.read().catch(() => undefined);
    const calls = h.fetch.mock.calls.length;
    for (let i = 0; i < 20; i++) await h.read().catch(() => undefined);
    expect(h.fetch).toHaveBeenCalledTimes(calls);
    expect(h.guard.state()).toBe('open');
  });

  it('closes after the cooldown when one probe read succeeds', async () => {
    const h = harness([LIMITED, LIMITED, LIMITED, EMPTY_DAY]);
    await h.read().catch(() => undefined);
    expect(h.guard.state()).toBe('open');
    h.advance(30_000);
    expect(h.guard.state()).toBe('half_open');
    await expect(h.read()).resolves.toEqual({ items: [] });
    expect(h.guard.state()).toBe('closed');
    expect(logs.info).toHaveBeenCalledWith({}, 'Google Calendar reads back');
  });

  it('a failed probe reopens for longer (one try, cooldown doubled)', async () => {
    const h = harness([LIMITED]);
    await h.read().catch(() => undefined);
    h.advance(30_000);
    const before = h.fetch.mock.calls.length;
    const err = (await h.read().catch((e: unknown) => e)) as GoogleCalendarUnavailableError;
    expect(h.fetch.mock.calls.length - before).toBe(1);
    expect(err.retryAfterMs).toBe(60_000);
  });

  it("this process's own limiter pauses reads for a second, not Google's cooldown", async () => {
    const h = harness([EMPTY_DAY], { acquire: () => false });
    const err = (await h.read().catch((e: unknown) => e)) as GoogleCalendarUnavailableError;
    expect(err.reason).toBe('rate_limited');
    expect(err.retryAfterMs).toBe(1_000);
    expect(h.fetch).not.toHaveBeenCalled();
  });

  it('logs once per window, however many reads were refused', async () => {
    const h = harness([LIMITED]);
    for (let i = 0; i < 50; i++) await h.read().catch(() => undefined);
    expect(logs.warn).toHaveBeenCalledTimes(1);
    h.advance(61_000);
    await h.read().catch(() => undefined);
    expect(logs.warn).toHaveBeenCalledTimes(2);
    expect(logs.warn.mock.calls[1][0]).toMatchObject({ refused: 50 });
  });
});

describe('unavailable is not empty', () => {
  const env = { GOOGLE_CALENDAR_READ_BACKOFF: 'on' };

  it('a read that got an empty day answers as before, with no status', async () => {
    const h = harness([EMPTY_DAY]);
    const out = await withGoogleReadStatus(async () => (await h.read()).items, env);
    expect(out).toEqual([]);
  });

  it('a read Google refused answers with a structured status, carrying the rest', async () => {
    const h = harness([LIMITED]);
    const out = await withGoogleReadStatus(async () => {
      await h.read().catch(() => undefined); // the calendar service falls back like this
      return 'Your calendar is clear today.';
    }, env);
    expect(out).toEqual({
      calendar: 'unavailable',
      provider: 'google',
      reason: 'rate_limited',
      retryAfterSeconds: 30,
      eventsMayBeMissing: true,
      partialAnswer: 'Your calendar is clear today.',
    });
  });

  it('flag off: the read is returned untouched even when Google refused', async () => {
    const h = harness([LIMITED]);
    const out = await withGoogleReadStatus(async () => {
      await h.read().catch(() => undefined);
      return 'Your calendar is clear today.';
    }, {});
    expect(out).toBe('Your calendar is clear today.');
  });

  it("the calendar service's fallback line is not logged per refused read", () => {
    const service = { error: vi.fn() };
    logGoogleFallback(service, new GoogleCalendarUnavailableError('rate_limited', 1000), 'u1');
    expect(service.error).not.toHaveBeenCalled();
    logGoogleFallback(service, new Error('boom'), 'u1');
    expect(service.error).toHaveBeenCalledWith(
      { error: 'Error: boom', userId: 'u1' },
      'Google Calendar failed, falling back'
    );
  });
});

describe('retryAfterMs', () => {
  it('reads seconds and HTTP dates; ignores junk', () => {
    expect(retryAfterMs('3', 0)).toBe(3000);
    expect(retryAfterMs(new Date(10_000).toUTCString(), 4_000)).toBe(6_000);
    expect(retryAfterMs('soon', 0)).toBeUndefined();
    expect(retryAfterMs(null, 0)).toBeUndefined();
  });
});

describe('getEvents (google-calendar-oauth)', () => {
  const limiter = getRateLimiter('google-calendar');
  const drain = () => {
    while (limiter.tryAcquire());
  };
  afterEach(() => {
    delete process.env.GOOGLE_CALENDAR_READ_BACKOFF;
    limiter.reset();
    vi.unstubAllGlobals();
  });

  it('flag off: a limiter refusal still returns no events, as before', async () => {
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    drain();
    await expect(getEvents('t', 'primary', new Date(0), new Date(1))).resolves.toEqual([]);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('flag on: a limiter refusal throws unavailable instead of returning no events', async () => {
    process.env.GOOGLE_CALENDAR_READ_BACKOFF = 'on';
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('', { status: 429 }))
    );
    drain();
    await expect(getEvents('t', 'primary', new Date(0), new Date(1))).rejects.toBeInstanceOf(
      GoogleCalendarUnavailableError
    );
  });
});
