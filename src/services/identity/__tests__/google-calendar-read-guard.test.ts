import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const logs = vi.hoisted(() => ({ warn: vi.fn(), info: vi.fn(), error: vi.fn(), debug: vi.fn() }));
vi.mock('../../../utils/safe-logger.js', () => ({
  createLogger: () => logs,
  getLogger: () => logs,
}));

import {
  createReadGuard,
  GoogleCalendarUnavailableError,
  type ReadGuardDeps,
} from '../google-calendar-read-breaker.js';
import { logGoogleFallback } from '../google-calendar-read-guard.js';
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
    onRefused: vi.fn(),
  };
  const guard = createReadGuard(deps);
  const read = () =>
    guard.getJson<{ items?: unknown[] }>('https://example.test/e', 't', 'get events');
  return { guard, fetch, sleeps, read, advance: (ms: number) => (clock += ms) };
}

/** `n` refused-or-not reads, each after the last (the breaker reads its state per read). */
const readInTurn = async (read: () => Promise<unknown>, n: number): Promise<void> =>
  Array.from({ length: n }).reduce<Promise<void>>(async (prev) => {
    await prev;
    await read().catch(() => undefined);
  }, Promise.resolve());

/** Tries per read (google-calendar-read-breaker.ts), pinned here. */
const TRIES = 3;
const LIMITED: Reply = { status: 429 };
const EMPTY_DAY: Reply = { status: 200, body: { items: [] } };

beforeEach(() => {
  logs.warn.mockClear();
  logs.info.mockClear();
  logs.error.mockClear();
});

describe('bounded retry', () => {
  it('stops after TRIES when Google keeps refusing, then throws unavailable', async () => {
    const h = harness([LIMITED]);
    await expect(h.read()).rejects.toMatchObject({ reason: 'rate_limited' });
    expect(h.fetch).toHaveBeenCalledTimes(TRIES);
    expect(h.sleeps).toHaveLength(TRIES - 1);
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
    expect(quota.fetch).toHaveBeenCalledTimes(TRIES);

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
    await readInTurn(h.read, 20);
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
    await readInTurn(h.read, 50);
    expect(logs.warn).toHaveBeenCalledTimes(1);
    h.advance(61_000);
    await h.read().catch(() => undefined);
    expect(logs.warn).toHaveBeenCalledTimes(2);
    expect(logs.warn.mock.calls[1][0]).toMatchObject({ refused: 50 });
  });
});

describe("unavailable is not empty (each user's guard, through withGoogleReadStatus)", () => {
  const env = { GOOGLE_CALENDAR_READ_BACKOFF: 'on' };
  const URL = 'https://www.googleapis.com/calendar/v3/calendars/primary/events';
  /** A fresh guard module (and limiter), so each case starts with every breaker closed. */
  const fresh = async () => {
    vi.resetModules();
    return import('../google-calendar-read-guard.js');
  };
  const googleSays = (status: number, body: string, headers: Record<string, string> = {}) =>
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(body, { status, headers }))
    );
  afterEach(() => vi.unstubAllGlobals());

  it('a read that got an empty day answers as before, with no status', async () => {
    const guard = await fresh();
    googleSays(200, '{"items":[]}');
    const out = await guard.withGoogleReadStatus(
      async () => guard.guardedGoogleItems('u1', URL, 't', 'get events'),
      () => 'never asked',
      env
    );
    expect(out).toEqual([]);
  });

  it("a read Google refused answers with a structured status, its partial answer the caller's", async () => {
    const guard = await fresh();
    // An HTTP-date Retry-After two minutes out: past the wait cap, so the breaker answers at once.
    googleSays(429, '', { 'retry-after': new Date(Date.now() + 120_000).toUTCString() });
    const out = await guard.withGoogleReadStatus(
      async () => {
        await guard.guardedGoogleItems('u1', URL, 't', 'get events').catch(() => undefined);
        guard.listedWithoutGoogle([{}, {}]); // the service's fallback listed two
        return 'Two from elsewhere.';
      },
      (said, listed) => ({ said, listed }),
      env
    );
    expect(out).toMatchObject({
      calendar: 'unavailable',
      provider: 'google',
      reason: 'rate_limited',
      eventsMayBeMissing: true,
      partialAnswer: { said: 'Two from elsewhere.', listed: 2 },
    });
    const seconds = (out as { retryAfterSeconds: number }).retryAfterSeconds;
    expect(seconds).toBeGreaterThanOrEqual(118);
    expect(seconds).toBeLessThanOrEqual(120);
  });

  it('flag off: the read is returned untouched even when Google refused', async () => {
    const guard = await fresh();
    googleSays(429, '', { 'retry-after': '120' });
    const out = await guard.withGoogleReadStatus(
      async () => {
        await guard.guardedGoogleItems('u1', URL, 't', 'get events').catch(() => undefined);
        return 'Your calendar is clear today.';
      },
      () => 'never asked',
      {}
    );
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
    await expect(
      getEvents('t', 'primary', new Date(0), new Date(1), { userId: 'u1' })
    ).resolves.toEqual([]);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('flag on: a limiter refusal throws unavailable instead of returning no events', async () => {
    process.env.GOOGLE_CALENDAR_READ_BACKOFF = 'on';
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('', { status: 429 }))
    );
    drain();
    await expect(
      getEvents('t', 'primary', new Date(0), new Date(1), { userId: 'u1' })
    ).rejects.toBeInstanceOf(GoogleCalendarUnavailableError);
  });

  it("flag on: this process's own limiter is one budget for every user, so it refuses them all", async () => {
    process.env.GOOGLE_CALENDAR_READ_BACKOFF = 'on';
    const fetch = vi.fn(async () => new Response('{"items":[]}', { status: 200 }));
    vi.stubGlobal('fetch', fetch);
    const refuse = vi.spyOn(limiter, 'tryAcquire').mockReturnValue(false); // held empty, no refill
    const read = (userId: string) =>
      getEvents(`t-${userId}`, 'primary', new Date(0), new Date(1), { userId });
    try {
      await expect(read('u-limit-a')).rejects.toMatchObject({ retryAfterMs: 1_000 });
      await expect(read('u-limit-b')).rejects.toMatchObject({ retryAfterMs: 1_000 });
      expect(fetch).not.toHaveBeenCalled();
    } finally {
      refuse.mockRestore();
    }
  });
});
