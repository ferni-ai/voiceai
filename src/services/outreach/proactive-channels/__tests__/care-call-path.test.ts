/**
 * The daily care call (DAILY_CARE_CALL), end to end: the per-minute scheduler handler, the
 * proactive run, the channel policy, placeSelfCall and LiveKit, and the outreach log. Only the
 * first five cohort holders are ever rung; the call comes at their hour, once a day; a miss is
 * texted once and rung again the next day; a crisis quiet window, or a crisis read that fails,
 * sends nothing. Firestore is in memory; LiveKit, Firebase Auth, Twilio and the model are stubbed.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { pathFirestore } from './path-firestore.js';

const docs = new Map<string, Record<string, unknown>>();
const texts: string[] = [];
const dials: Array<{ phone: string; room: string }> = [];
const state = vi.hoisted(() => ({ phoneDoes: 'answer' as 'answer' | number, crisisDown: false }));

/** The store, with every crisis_signals read failing while crisisDown is set. */
function failingCrisis(db: object): object {
  const wrap = (node: object): object =>
    new Proxy(node, {
      get(target, prop) {
        const value = Reflect.get(target, prop) as unknown;
        if (prop === 'collection') {
          return (n: string) => {
            if (n === 'crisis_signals') throw new Error('crisis read failed');
            return wrap((target as { collection: (n: string) => object }).collection(n));
          };
        }
        if (prop === 'doc') {
          return (id: string) => wrap((target as { doc: (id: string) => object }).doc(id));
        }
        return typeof value === 'function' ? value.bind(target) : value;
      },
    });
  return wrap(db);
}

const logged = vi.hoisted(() => [] as Array<{ level: string; fields: unknown; msg: string }>);
vi.mock('../../../../utils/safe-logger.js', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../../utils/safe-logger.js')>();
  const keep = (level: string) => (fields: unknown, msg: string) =>
    void logged.push({ level, fields, msg });
  return {
    ...real,
    createLogger: (ctx: { module?: string }) =>
      ctx.module === 'CareCall'
        ? { info: keep('info'), warn: keep('warn'), error: keep('error'), debug: keep('debug') }
        : real.createLogger(ctx as never),
  };
});

vi.mock('../../../superhuman/firestore-utils.js', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  getFirestoreDb: () => pathFirestore(docs),
}));
// The opt-out stores, the cohort flags and the care call's crisis read use the canonical module.
vi.mock('../../../../utils/firestore-utils.js', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  getFirestoreDb: () =>
    state.crisisDown ? failingCrisis(pathFirestore(docs)) : pathFirestore(docs),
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
vi.mock('livekit-server-sdk', () => ({
  RoomServiceClient: class {
    async createRoom() {}
  },
  AgentDispatchClient: class {
    async createDispatch() {}
  },
  SipClient: class {
    async createSipParticipant(_trunk: string, phone: string, room: string) {
      dials.push({ phone, room });
      if (state.phoneDoes !== 'answer') {
        throw Object.assign(new Error('twirp error unknown: INVITE failed'), {
          metadata: { sip_status_code: String(state.phoneDoes) },
        });
      }
    }
  },
}));

const { handleDeliverScheduledActions } =
  await import('../../../../api/scheduled-jobs/background-delivery-jobs.js');
const { forgetFlagCache } = await import('../../../platform/cohort-flags.js');

const HOUR = 3600_000;
// 11:00 in New York.
const NOW = new Date('2026-10-12T15:00:00Z');
const PEOPLE = ['care-a', 'care-b', 'care-c', 'care-d', 'care-e', 'care-f', 'care-g'];
const A = 'care-a';
const ENV = {
  PROACTIVE_CHANNELS: 'on',
  COHORT_FLAGS: 'on',
  DAILY_CARE_CALL: 'on',
  SIP_TRUNK_ID: 'ST_test',
  LIVEKIT_URL: 'wss://lk.test',
  LIVEKIT_API_KEY: 'key',
  LIVEKIT_API_SECRET: 'lk-secret',
};

async function runHandler(): Promise<void> {
  const res = { writeHead: () => res, setHeader: () => undefined, end: () => undefined };
  await handleDeliverScheduledActions(
    { url: '/api/jobs/deliver-scheduled-actions' } as never,
    res as never
  );
}
function enroll(uid: string, prefs: Record<string, unknown> = {}): void {
  docs.set(`bogle_users/${uid}`, {
    contactInfo: { timezone: 'America/New_York' },
    lastContact: new Date(NOW.getTime() - 30 * HOUR).toISOString(),
    outreachPreferences: { channels: ['sms', 'voice_call'], ...prefs },
  });
  docs.set(`feature_flag_overrides/${uid}`, {
    flags: { PROACTIVE_CHANNELS: 'on', DAILY_CARE_CALL: 'on' },
  });
}
const careLogs = (uid: string) =>
  [...docs.entries()].filter(([p]) =>
    p.startsWith(`bogle_users/${uid}/proactive_outreach_log/care_call:`)
  );
const notes = (uid: string) =>
  [...docs.keys()].filter((p) => p.startsWith(`bogle_users/${uid}/pending_messages/`));
async function at(ms: number): Promise<void> {
  vi.setSystemTime(new Date(ms));
  forgetFlagCache();
  await runHandler();
}

beforeEach(() => {
  process.env.LOG_HASH_SECRET = 'test-hash-secret';
  docs.clear();
  texts.length = 0;
  dials.length = 0;
  logged.length = 0;
  state.phoneDoes = 'answer';
  state.crisisDown = false;
  forgetFlagCache();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  Object.assign(process.env, ENV);
});
afterEach(() => {
  delete process.env.LOG_HASH_SECRET;
  vi.useRealTimers();
  for (const k of Object.keys(ENV)) delete process.env[k];
});

describe('the daily care call', () => {
  it('rings each person in the pilot once a day at their hour', async () => {
    enroll(A);
    await runHandler();
    expect(dials).toHaveLength(1);
    expect(careLogs(A)).toHaveLength(1);
    expect(careLogs(A)[0][1]).toMatchObject({
      kind: 'care_call',
      channel: 'voice_call',
      outcome: 'answered',
    });

    await at(NOW.getTime() + 2 * HOUR);
    expect(dials).toHaveLength(1);

    await at(NOW.getTime() + 24 * HOUR);
    expect(dials).toHaveLength(2);
  });

  it('only the first five holders by id are ever rung', async () => {
    for (const uid of PEOPLE) enroll(uid);
    await runHandler();
    expect(dials).toHaveLength(5);
    expect(careLogs('care-f')).toHaveLength(0);
    expect(careLogs('care-g')).toHaveLength(0);
  });

  it('nothing while the server flag is off, cohort flag or not', async () => {
    delete process.env.DAILY_CARE_CALL;
    enroll(A);
    await runHandler();
    expect(dials).toHaveLength(0);
    expect(careLogs(A)).toHaveLength(0);
  });

  it('waits for their chosen hour', async () => {
    enroll(A, { careCallHour: 14 });
    await runHandler();
    expect(dials).toHaveLength(0);
    await at(NOW.getTime() + 3 * HOUR);
    expect(dials).toHaveLength(1);
  });

  it('with calls turned off, nothing goes: no text and no note in the app', async () => {
    enroll(A, { channels: ['sms'] });
    await runHandler();
    expect(dials).toHaveLength(0);
    expect(texts).toHaveLength(0);
    expect(notes(A)).toHaveLength(0);
    expect(careLogs(A)).toHaveLength(0);
  });

  it('a missed care call is texted once and rung again the next day', async () => {
    state.phoneDoes = 480;
    enroll(A);
    await runHandler();
    expect(careLogs(A)[0][1]).toMatchObject({ outcome: 'no_answer', fallbackChannel: 'sms' });
    expect(texts).toHaveLength(1);
    expect(notes(A)).toHaveLength(0);

    await at(NOW.getTime() + 2 * HOUR);
    expect(texts).toHaveLength(1);
    expect(dials).toHaveLength(1);

    state.phoneDoes = 'answer';
    await at(NOW.getTime() + 24 * HOUR);
    expect(dials).toHaveLength(2);
  });

  it('on: a care call inside the quiet window is not dialled; the same call with no crisis is', async () => {
    enroll(A);
    docs.set(`minor_care_holds/${A}`, { quietUntil: NOW.getTime() + 2 * HOUR });
    await runHandler();
    expect(dials).toHaveLength(0);
    await at(NOW.getTime() + 3 * HOUR);
    expect(dials).toHaveLength(1);
  });

  it('on: what the run logs for a held care call holds no crisis word, level or session', async () => {
    enroll(A);
    docs.set(`minor_care_holds/${A}`, { quietUntil: NOW.getTime() + 24 * HOUR });
    await runHandler();
    state.crisisDown = true;
    docs.delete(`minor_care_holds/${A}`);
    await at(NOW.getTime() + HOUR);
    expect(dials).toHaveLength(0);
    const said = JSON.stringify([
      logged,
      [...docs.entries()].filter(([p]) => p.includes('outreach_log')),
    ]);
    expect(said).not.toMatch(/crisis|suicid|self.?harm|988|911|severity|session|immediate/i);
    expect(logged.map((l) => l.fields)).toEqual([
      { outcome: 'care_call_quiet' },
      // An unreadable history reads as quiet (crisisQuietNow), and is logged the same way.
      { outcome: 'care_call_quiet' },
    ]);
  });

  it('nothing inside a crisis quiet window', async () => {
    enroll(A);
    docs.set(`minor_care_holds/${A}`, { quietUntil: NOW.getTime() + 24 * HOUR });
    await runHandler();
    expect(dials).toHaveLength(0);
    expect(texts).toHaveLength(0);
    expect(careLogs(A)).toHaveLength(0);
  });

  it('nothing when the crisis history cannot be read', async () => {
    state.crisisDown = true;
    enroll(A);
    await runHandler();
    expect(dials).toHaveLength(0);
    expect(careLogs(A)).toHaveLength(0);
  });
});
