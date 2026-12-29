/**
 * CRISIS_QUIET_HOLDS_OUTREACH: the shared trigger publisher holds outreach in the quiet time
 * after a crisis, and when the record can't be read. Off: as on main.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const quiet = vi.hoisted(() => ({ now: vi.fn(async () => false) }));
const publish = vi.hoisted(() => vi.fn(async () => ({ messageId: 'm-1' })));

vi.mock('../../safety/index.js', () => ({
  abuseHoldsOutreach: vi.fn(async () => false),
  crisisQuietNow: quiet.now,
}));
vi.mock('../../pubsub/pubsub-client.js', () => ({
  getPubSubClient: () => ({ publish }),
}));
vi.mock('../../../utils/firestore-utils.js', () => ({ getFirestoreDb: () => null }));
const logged = vi.hoisted(() => [] as unknown[]);
vi.mock('../../../utils/safe-logger.js', () => {
  const keep = (...args: unknown[]): void => void logged.push(args);
  return { createLogger: () => ({ info: keep, warn: keep, error: keep, debug: keep }) };
});

const { outreachCrisisQuiet } = await import('../outreach-crisis-quiet.js');
const { publishOutreachTrigger } = await import('../trigger-publisher.js');

const ON = { CRISIS_QUIET_HOLDS_OUTREACH: 'on' };
const TRIGGER = {
  userId: 'user-fictional-1',
  type: 'habit_check',
  priority: 'medium',
  reason: 'a habit check',
} satisfies Parameters<typeof publishOutreachTrigger>[0];

beforeEach(() => {
  quiet.now.mockReset();
  quiet.now.mockResolvedValue(false);
  publish.mockClear();
});
afterEach(() => vi.unstubAllEnvs());

describe('outreachCrisisQuiet', () => {
  it('holds in the quiet time and when the record cannot be read', async () => {
    const inQuiet = async (): Promise<boolean> => true;
    const outOfQuiet = async (): Promise<boolean> => false;
    const unreadable = async (): Promise<boolean> => {
      throw new Error('no database');
    };
    expect(await outreachCrisisQuiet('u', ON, inQuiet)).toBe(true);
    expect(await outreachCrisisQuiet('u', ON, unreadable)).toBe(true);
    expect(await outreachCrisisQuiet('u', ON, outOfQuiet)).toBe(false);
  });

  it('holds nothing with the flag off', async () => {
    expect(await outreachCrisisQuiet('u', {}, async () => true)).toBe(false);
  });
});

describe('publishOutreachTrigger with CRISIS_QUIET_HOLDS_OUTREACH', () => {
  it('on: a trigger in the quiet time is not published', async () => {
    vi.stubEnv('CRISIS_QUIET_HOLDS_OUTREACH', 'on');
    quiet.now.mockResolvedValue(true);
    const result = await publishOutreachTrigger(TRIGGER);
    expect(result).toMatchObject({ success: false, error: 'quiet' });
    expect(publish).not.toHaveBeenCalled();
  });

  it('on: the returned error and every log line hold no crisis word, level or session', async () => {
    vi.stubEnv('CRISIS_QUIET_HOLDS_OUTREACH', 'on');
    logged.length = 0;
    quiet.now.mockResolvedValue(true);
    const held = await publishOutreachTrigger({ ...TRIGGER, sessionId: 'session-fictional-9' });
    quiet.now.mockRejectedValue(new Error('crisis record read failed'));
    const unreadable = await publishOutreachTrigger(TRIGGER);
    const said = JSON.stringify([held.error, unreadable.error, logged]);
    expect(unreadable.success).toBe(false);
    expect(said).not.toMatch(
      /crisis|988|911|suicid|self.?harm|session-fictional-9|severity|level/i
    );
  });

  it('on: a trigger outside the quiet time is published', async () => {
    vi.stubEnv('CRISIS_QUIET_HOLDS_OUTREACH', 'on');
    const result = await publishOutreachTrigger(TRIGGER);
    expect(result.success).toBe(true);
    expect(publish).toHaveBeenCalledTimes(1);
  });

  it('off: a trigger in the quiet time is published, as on main', async () => {
    vi.stubEnv('CRISIS_QUIET_HOLDS_OUTREACH', 'off');
    quiet.now.mockResolvedValue(true);
    const result = await publishOutreachTrigger(TRIGGER);
    expect(result.success).toBe(true);
    expect(quiet.now).not.toHaveBeenCalled();
  });
});
