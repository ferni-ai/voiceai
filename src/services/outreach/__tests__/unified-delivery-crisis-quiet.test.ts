/**
 * CRISIS_QUIET_HOLDS_OUTREACH in unified-delivery deliver() (#6544): the direct sends (the daily
 * scheduler and the onboarding check-ins) are held inside the quiet window after a crisis, and
 * when the window can't be read. Off, deliver() runs as on main. Fixtures are invented.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const quiet = vi.hoisted(() => ({ now: true, throws: false }));
const added = vi.hoisted(() => [] as unknown[]);
vi.mock('../../safety/index.js', async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  crisisQuietNow: async () => {
    if (quiet.throws) throw new Error('store down');
    return quiet.now;
  },
}));
vi.mock('../../superhuman/firestore-utils.js', () => {
  const sink = {
    doc: () => ({ collection: () => sink, set: async (d: unknown) => void added.push(d) }),
    add: async (d: unknown) => void added.push(d),
  };
  return { getFirestoreDb: () => ({ collection: () => sink }) };
});

import { deliver } from '../unified-delivery.js';

const CHECK_IN: Parameters<typeof deliver>[0] = {
  userId: 'member-delivery-quiet',
  channel: 'in_app',
  content: {
    text: 'Thinking of you today.',
    ssml: '<speak>Thinking of you today.</speak>',
    personaId: 'ferni',
    reason: 'daily',
    confidence: 0.9,
  },
  outreachType: 'thinking_of_you',
};

beforeEach(() => {
  quiet.now = true;
  quiet.throws = false;
  added.length = 0;
});
afterEach(() => vi.unstubAllEnvs());

describe('deliver(): CRISIS_QUIET_HOLDS_OUTREACH', () => {
  it('off: a daily check-in is delivered, quiet window or not', async () => {
    vi.stubEnv('CRISIS_QUIET_HOLDS_OUTREACH', 'off');
    expect((await deliver(CHECK_IN)).success).toBe(true);
    expect(added.length).toBeGreaterThan(0);
  });

  it('on: a daily check-in is held inside the quiet window', async () => {
    vi.stubEnv('CRISIS_QUIET_HOLDS_OUTREACH', 'on');
    expect(await deliver(CHECK_IN)).toEqual({ success: false, channel: 'in_app', error: 'quiet' });
    expect(added).toHaveLength(0);
  });

  it('on: held when the window cannot be read', async () => {
    vi.stubEnv('CRISIS_QUIET_HOLDS_OUTREACH', 'on');
    quiet.throws = true;
    expect((await deliver(CHECK_IN)).success).toBe(false);
    expect(added).toHaveLength(0);
  });

  it('on: delivered when no crisis is in the window', async () => {
    vi.stubEnv('CRISIS_QUIET_HOLDS_OUTREACH', 'on');
    quiet.now = false;
    expect((await deliver(CHECK_IN)).success).toBe(true);
  });
});
