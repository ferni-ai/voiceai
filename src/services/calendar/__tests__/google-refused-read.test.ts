/**
 * GOOGLE_CALENDAR_READ_BACKOFF through the real day read: the calendar service, the
 * oauth read and each user's breaker, with Google stubbed per access token.
 *
 * One user refused (429, or their own quota) never refuses another user's read, and a
 * calendar tool read Google refused never says the day is clear.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/** What another source (Ferni's own store) lists for fay's day; nobody else has anything there. */
const PIANO = vi.hoisted(() => ({
  id: 'u1',
  title: 'Piano lesson',
  startTime: new Date('2026-12-28T16:00:00Z'),
  endTime: new Date('2026-12-28T17:00:00Z'),
  isAllDay: false,
  attendees: [],
  status: 'confirmed',
  source: 'ferni',
}));

vi.mock('../../../utils/safe-logger.js', () => {
  const quiet = { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() };
  return { getLogger: () => quiet, createLogger: () => quiet };
});
vi.mock('../../identity/google-calendar-oauth.js', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  getValidAccessToken: vi.fn(async (userId: string) => `token-${userId}`),
  isCalendarConfigured: vi.fn(async () => true),
}));
vi.mock('../unified-calendar-store.js', () => ({
  hasAnyProviderConnected: vi.fn(async () => false),
  getEventsForDay: vi.fn(async (userId: string) => (userId === 'fay' ? [PIANO] : [])),
  getEvents: vi.fn(async () => []),
  createEvent: vi.fn(),
  updateEvent: vi.fn(),
  deleteEvent: vi.fn(),
}));
vi.mock('../local-events-merge.js', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  readLocalCalendarEventsInRange: vi.fn(async () => []),
}));

import { getEventsForDay } from '../calendar-service.js';
import { CALENDAR_MAYBE_INCOMPLETE, CALENDAR_UNCHECKED } from '../not-connected-copy.js';
import { gateCalendarTools } from '../../../tools/domains/calendar/calendar-connection-gate.js';
import type { ToolContext, ToolDefinition } from '../../../tools/registry/types.js';
import { getRateLimiter } from '../../../tools/rate-limiter.js';

const DAY = new Date('2026-12-28T12:00:00Z');
const DENTIST = {
  id: 'g1',
  summary: 'Dentist',
  start: { dateTime: '2026-12-28T10:00:00Z' },
  end: { dateTime: '2026-12-28T11:00:00Z' },
};
const CLEAR = 'Your calendar is clear today.';

/** What Google answers each user's token: a 429, their own quota, or one event. */
const REPLIES: Record<string, () => Response> = {
  'Bearer token-ann': () => new Response('', { status: 429, headers: { 'retry-after': '120' } }),
  'Bearer token-cal': () =>
    new Response('{"error":{"errors":[{"reason":"userRateLimitExceeded"}]}}', { status: 403 }),
  'Bearer token-eve': () => new Response('', { status: 429, headers: { 'retry-after': '120' } }),
  'Bearer token-fay': () => new Response('', { status: 429, headers: { 'retry-after': '120' } }),
  'Bearer token-gil': () => new Response('', { status: 429, headers: { 'retry-after': '120' } }),
};
const fetches: string[] = [];
const fetchesFor = (userId: string): number =>
  fetches.filter((auth) => auth === `Bearer token-${userId}`).length;

beforeEach(() => {
  process.env.GOOGLE_CALENDAR_READ_BACKOFF = 'on';
  vi.stubGlobal(
    'fetch',
    vi.fn(async (_url: string, init: { headers: Record<string, string> }) => {
      const auth = init.headers.Authorization;
      fetches.push(auth);
      const reply = REPLIES[auth];
      return reply ? reply() : new Response(JSON.stringify({ items: [DENTIST] }), { status: 200 });
    })
  );
});
afterEach(() => {
  delete process.env.GOOGLE_CALENDAR_READ_BACKOFF;
  vi.unstubAllGlobals();
});

const titles = async (userId: string): Promise<string[]> =>
  (await getEventsForDay(userId, DAY)).map((e) => e.title);

describe("one user's refusal never refuses another user's read", () => {
  it('(a) ann gets a 429 with Retry-After 120; bob still reads Google and hears his event', async () => {
    expect(await titles('ann')).toEqual([]);
    expect(fetchesFor('ann')).toBe(1);
    expect(await titles('bob')).toEqual(['Dentist']);
    expect(fetchesFor('bob')).toBe(1);
  });

  it('(b) cal runs out of their own quota (403); dan still reads Google and hears his event', async () => {
    expect(await titles('cal')).toEqual([]);
    expect(fetchesFor('cal')).toBeGreaterThan(0);
    expect(await titles('dan')).toEqual(['Dentist']);
    expect(fetchesFor('dan')).toBe(1);
  });

  it("(c) gil's own breaker stays open after hal's read: gil's next read never reaches Google", async () => {
    expect(await titles('gil')).toEqual([]);
    expect(fetchesFor('gil')).toBe(1);
    expect(await titles('hal')).toEqual(['Dentist']);
    expect(await titles('gil')).toEqual([]);
    expect(fetchesFor('gil')).toBe(1);
  });
});

describe('a calendar tool read Google refused never says the day is clear', () => {
  /** A read tool that lists the day's titles, or says the day is clear: the gate wraps it. */
  const today = (userId: string) => {
    const def = {
      id: 'getCalendarToday',
      create: () => ({
        execute: async () => (await titles(userId)).join(', ') || CLEAR,
      }),
    } as unknown as ToolDefinition;
    const [gated] = gateCalendarTools([def]);
    const tool = gated.create({ userId } as unknown as ToolContext) as unknown as {
      execute: (params: unknown, options: unknown) => Promise<unknown>;
    };
    return tool.execute({}, {});
  };

  it('(d) refused, and no other source listed anything: unchecked, with no clear-day text', async () => {
    const out = await today('eve');
    expect(out).toMatchObject({ calendar: 'unavailable', partialAnswer: CALENDAR_UNCHECKED });
    expect(JSON.stringify(out)).not.toMatch(/clear/i);
  });

  it('(e) refused, and another source listed one event: that event, then the maybe-incomplete line', async () => {
    const out = await today('fay');
    expect(out).toMatchObject({
      calendar: 'unavailable',
      partialAnswer: `Piano lesson\n${CALENDAR_MAYBE_INCOMPLETE}`,
    });
  });

  it("this process's own limiter is one budget for every user: held empty, ivy and jon both hear unchecked", async () => {
    // Held empty, no refill: the limiter is shared on purpose, so its refusal reaches every user.
    const refuse = vi.spyOn(getRateLimiter('google-calendar'), 'tryAcquire').mockReturnValue(false);
    try {
      const heard = [await today('ivy'), await today('jon')];
      for (const out of heard) {
        expect(out).toMatchObject({ calendar: 'unavailable', partialAnswer: CALENDAR_UNCHECKED });
        expect(JSON.stringify(out)).not.toMatch(/clear/i);
      }
      expect(fetchesFor('ivy') + fetchesFor('jon')).toBe(0);
    } finally {
      refuse.mockRestore();
    }
  });
});
