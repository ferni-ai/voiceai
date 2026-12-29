/**
 * CRISIS_QUIET_HOLDS_OUTREACH in the per-minute proactive run (#6544): inside the quiet window
 * after a crisis, Ferni's own nudges (a follow-up on something they said they'd do, what's due
 * in their world) wait, and a window that can't be read holds them too. A reminder the person
 * set themselves that didn't reach them still goes out. Off, the run is as before. Firestore is
 * in memory; the quiet-window read, Firebase Auth, Twilio and the model are stubbed at the edge.
 * Fictional caller and number.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { pathFirestore } from './path-firestore.js';

const docs = new Map<string, Record<string, unknown>>();
const texts: string[] = [];
const h = vi.hoisted(() => ({ quiet: (async () => false) as () => Promise<boolean> }));

vi.mock('../../../superhuman/firestore-utils.js', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  getFirestoreDb: () => pathFirestore(docs),
}));
vi.mock('../../../../utils/firestore-utils.js', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  getFirestoreDb: () => pathFirestore(docs),
}));
vi.mock('../../../safety/index.js', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  crisisQuietNow: async () => h.quiet(),
}));
vi.mock('../../../workflows/scheduled-actions.js', () => ({
  deliverDueScheduledActions: vi.fn(async () => ({ due: 0, delivered: 0 })),
}));
vi.mock('../../../data-layer/hooks/superhuman-hooks.js', () => ({
  onCommitmentKeeperChange: vi.fn(async () => undefined),
}));
vi.mock('../../../identity/firebase-auth.js', () => ({
  getFirebaseUser: vi.fn(async () => ({ phoneNumber: '+15555550123' })),
}));
vi.mock('../../delivery/sms-delivery.js', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  isSMSDeliveryAvailable: () => true,
  sendSMS: vi.fn(async ({ body }: { to: string; body: string }) => {
    texts.push(body);
    return { success: true, messageSid: 'SM1' };
  }),
}));
vi.mock('../../../llm-utils.js', async () =>
  (await import('../../../../tests/helpers/no-model.js')).llmUtilsWithNoModel()
);

const { runProactiveChannelsTick } = await import('../proactive-tick.js');
const { defaultProactiveDeps } = await import('../default-deps.js');
const { forgetFlagCache } = await import('../../../platform/cohort-flags.js');

const USER = 'member-quiet-tick';
const HOUR = 3600_000;
const DAY = 24 * HOUR;
const NOW = new Date('2026-10-12T15:00:00Z');
const FOLLOW_UP = "Hey, it's Ferni. Last time you said you'd send the resume to Dana by Thursday. How did it go?"; // prettier-ignore
const WORLD = "Hey, it's Ferni. Thinking of you today (Mindy (sister): knee surgery, today). How's it going?"; // prettier-ignore
const REMINDER = "Hey, it's Ferni. I was meant to remind you earlier: call the pharmacy. Sorry that slipped. Did it happen?"; // prettier-ignore

function seedCommitment(): void {
  docs.set(`bogle_users/${USER}/commitments/c1`, {
    status: 'active',
    statement: 'I will send the resume to Dana by Thursday',
    createdAt: NOW.getTime() - 4 * DAY,
    followUpAfter: NOW.getTime() - HOUR,
    followUpCount: 0,
  });
}
function seedReminder(): void {
  docs.set(`bogle_users/${USER}/reminders/r1`, {
    message: 'call the pharmacy',
    status: 'missed',
    scheduledFor: new Date(NOW.getTime() - 3 * HOUR).toISOString(),
  });
}
const withWorld = () => ({
  ...defaultProactiveDeps(),
  worldDue: async () => [{ factId: 'f1', text: 'Mindy (sister): knee surgery, today.' }],
});

beforeEach(() => {
  process.env.LOG_HASH_SECRET = 'test-hash-secret';
  docs.clear();
  texts.length = 0;
  forgetFlagCache();
  h.quiet = async () => true;
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  process.env.PROACTIVE_CHANNELS = 'on';
  process.env.PROACTIVE_CHANNELS_USERS = USER;
  process.env.COACH_FOLLOW_THROUGH = 'on';
  docs.set(`bogle_users/${USER}`, {
    contactInfo: { timezone: 'America/New_York' },
    lastContact: new Date(NOW.getTime() - 30 * HOUR).toISOString(),
    outreachPreferences: { channels: ['sms'] },
  });
});
afterEach(() => {
  vi.useRealTimers();
  for (const k of ['LOG_HASH_SECRET', 'PROACTIVE_CHANNELS', 'PROACTIVE_CHANNELS_USERS'])
    delete process.env[k];
  delete process.env.COACH_FOLLOW_THROUGH;
  delete process.env.CRISIS_QUIET_HOLDS_OUTREACH;
});

describe('CRISIS_QUIET_HOLDS_OUTREACH in the proactive run', () => {
  it('off: a follow-up goes out inside the quiet window, as before', async () => {
    seedCommitment();
    await runProactiveChannelsTick(defaultProactiveDeps());
    expect(texts).toEqual([FOLLOW_UP]);
  });

  it("on: Ferni's follow-up and world nudge are held inside the quiet window", async () => {
    process.env.CRISIS_QUIET_HOLDS_OUTREACH = 'on';
    seedCommitment();
    await runProactiveChannelsTick(withWorld());
    expect(texts).toEqual([]);
    expect(docs.get(`bogle_users/${USER}/commitments/c1`)).toMatchObject({ followUpCount: 0 });
  });

  it('on: a window that cannot be read holds them too', async () => {
    process.env.CRISIS_QUIET_HOLDS_OUTREACH = 'on';
    h.quiet = async () => {
      throw new Error('read failed');
    };
    seedCommitment();
    await runProactiveChannelsTick(withWorld());
    expect(texts).toEqual([]);
  });

  it('on: a reminder the person set that missed them still goes out in the window', async () => {
    process.env.CRISIS_QUIET_HOLDS_OUTREACH = 'on';
    seedCommitment();
    seedReminder();
    await runProactiveChannelsTick(defaultProactiveDeps());
    expect(texts).toEqual([REMINDER]);
  });

  it('on: with no crisis in the window, a world nudge goes out', async () => {
    process.env.CRISIS_QUIET_HOLDS_OUTREACH = 'on';
    h.quiet = async () => false;
    await runProactiveChannelsTick(withWorld());
    expect(texts).toEqual([WORLD]);
  });
});
