/**
 * CRISIS_QUIET_HOLDS_OUTREACH (#6544) in the decision engine: a trigger added in-app (the 3-day
 * re-engagement trigger among them) is not sent inside the quiet time after a crisis, nor when the
 * window can't be read. Off, the same trigger goes out as on main. Fixtures are invented.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const quiet = vi.hoisted(() => ({ now: true, throws: false }));
vi.mock('../../safety/index.js', async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  crisisQuietNow: async () => {
    if (quiet.throws) throw new Error('store down');
    return quiet.now;
  },
}));
vi.mock('../firestore-persistence.js', async (orig) => {
  const real = await orig<Record<string, unknown>>();
  const quietly = async (): Promise<undefined> => undefined;
  return Object.fromEntries(Object.keys(real).map((k) => [k, quietly]));
});
vi.mock('../../../memory/redis-cache.js', () => ({
  getRedisCache: () => ({ isOutreachSuppressed: async () => ({ suppressed: false }) }),
}));
vi.mock('../scheduling/send-window-optimizer.js', async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  evaluateTiming: async () => ({ defer: false }),
}));

import { getOutreachDecisionEngine, type OutreachDecision } from '../decision-engine.js';

const USER = 'member-quiet-engine';

/** The 3-day re-engagement trigger (outreach-intelligence: more than 3 days since contact). */
const REENGAGE_3_DAY = {
  type: 'reengagement' as const,
  userId: USER,
  priority: 'urgent' as const,
  reason: 'Re-engagement: 3 days silent',
  context: { daysSilent: 3 },
};

async function sentFor(flag: 'on' | 'off'): Promise<OutreachDecision[]> {
  vi.stubEnv('CRISIS_QUIET_HOLDS_OUTREACH', flag);
  const engine = getOutreachDecisionEngine();
  engine.updateUserState(USER, {
    outreachEnabled: true,
    allowedChannels: ['email'],
    counters: { outreachToday: 0, outreachThisWeek: 0 },
  } as Parameters<typeof engine.updateUserState>[1]);
  const sent: OutreachDecision[] = [];
  const onReady = (d: OutreachDecision): void => void sent.push(d);
  engine.on('outreach-ready', onReady);
  engine.addTrigger(REENGAGE_3_DAY);
  await new Promise((resolve) => {
    setTimeout(resolve, 50);
  });
  engine.off('outreach-ready', onReady);
  return sent;
}

beforeEach(() => {
  quiet.now = true;
  quiet.throws = false;
});
afterEach(() => vi.unstubAllEnvs());

describe('decision engine: CRISIS_QUIET_HOLDS_OUTREACH', () => {
  it('off: the 3-day re-engagement trigger goes out, quiet window or not', async () => {
    expect(await sentFor('off')).toHaveLength(1);
  });

  it('on: the 3-day re-engagement trigger is held inside the quiet window', async () => {
    expect(await sentFor('on')).toHaveLength(0);
  });

  it('on: held when the window cannot be read', async () => {
    quiet.throws = true;
    expect(await sentFor('on')).toHaveLength(0);
  });

  it('on: goes out when no crisis is in the window', async () => {
    quiet.now = false;
    expect(await sentFor('on')).toHaveLength(1);
  });
});
