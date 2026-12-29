/**
 * CRISIS_QUIET_HOLDS_OUTREACH at send time in the outreach worker (#6544): a trigger queued before
 * a crisis and drained after it is held inside the quiet window, and when the window can't be
 * read. Off, the worker decides as on main. Fixtures are invented.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const quiet = vi.hoisted(() => ({ now: true, throws: false }));
vi.mock('../../services/safety/index.js', async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  crisisQuietNow: async () => {
    if (quiet.throws) throw new Error('store down');
    return quiet.now;
  },
}));
vi.mock('../../services/outreach/decision-engine.js', () => ({
  getOutreachDecisionEngine: () => ({
    getUserState: () => ({
      outreachEnabled: true,
      counters: { outreachToday: 0 },
      preferences: { maxPerDay: 5, preferredChannel: 'sms' },
    }),
  }),
}));

const { evaluateTrigger } = await import('../outreach-worker.js');

/** Queued before the crisis; the worker drains it after. */
const QUEUED: Parameters<typeof evaluateTrigger>[0] = {
  id: 't-queued',
  userId: 'member-worker-quiet',
  type: 'reengagement',
  priority: 'medium',
  reason: 'r',
  createdAt: '2026-10-11T15:00:00Z',
};

beforeEach(() => {
  quiet.now = true;
  quiet.throws = false;
  vi.stubEnv('TZ', 'UTC');
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-10-12T15:00:00Z')); // outside the worker's own quiet hours
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe('outreach worker: CRISIS_QUIET_HOLDS_OUTREACH at send time', () => {
  it('off: a queued trigger sends, quiet window or not', async () => {
    vi.stubEnv('CRISIS_QUIET_HOLDS_OUTREACH', 'off');
    expect((await evaluateTrigger(QUEUED)).shouldSend).toBe(true);
  });

  it('on: a trigger queued before a crisis is held at send time', async () => {
    vi.stubEnv('CRISIS_QUIET_HOLDS_OUTREACH', 'on');
    expect(await evaluateTrigger(QUEUED)).toEqual({ shouldSend: false, reason: 'Quiet' });
  });

  it('on: held when the window cannot be read', async () => {
    vi.stubEnv('CRISIS_QUIET_HOLDS_OUTREACH', 'on');
    quiet.throws = true;
    expect((await evaluateTrigger(QUEUED)).shouldSend).toBe(false);
  });

  it('on: sends when no crisis is in the window', async () => {
    vi.stubEnv('CRISIS_QUIET_HOLDS_OUTREACH', 'on');
    quiet.now = false;
    expect((await evaluateTrigger(QUEUED)).shouldSend).toBe(true);
  });
});
