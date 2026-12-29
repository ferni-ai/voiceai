/**
 * CRISIS_QUIET_HOLDS_OWNER_CALLS on Ferni's proactive calls (conversational-calls.ts): a call to
 * the owner's own number inside the quiet window is not scheduled, and one that was scheduled
 * before the window began is cancelled at the dial, on the Twilio path and the live-agent path.
 * Every entry that reaches scheduleProactiveCall is held the same way. A call to anyone else,
 * and every call with the flag off, rings as before.
 *
 * The real senders, readRecentCrisis and userReach run over an in-memory Firestore; only Twilio,
 * LiveKit, Firebase Auth, the content model, the clock-of-day quiet hours and the deferred job's
 * claim are faked. All records are fictional.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { pathFirestore } from '../proactive-channels/__tests__/path-firestore.js';

const UID = 'owner-uid-proactive';
const OWNER = '+15555550142';
const OTHER = '+15555550199';
const DAY = 24 * 3600_000;

const hook = vi.hoisted(() => ({ crisisOnSave: false }));
/** Saving a scheduled call can start the window, as a crisis between scheduling and dialling. */
class Docs extends Map<string, Record<string, unknown>> {
  override set(path: string, data: Record<string, unknown>): this {
    super.set(path, data);
    if (hook.crisisOnSave && path.includes('/scheduled_calls/')) crisisRecord(0);
    return this;
  }
}
const docs = new Docs();
const db = () => {
  const real = pathFirestore(docs as Map<string, never>) as Record<string, unknown>;
  return {
    ...real,
    collectionGroup: (name: string) => {
      const where: Array<[string, unknown]> = [];
      const q = {
        where: (f: string, _op: string, v: unknown) => (where.push([f, v]), q),
        limit: () => q,
        get: async () => {
          const hits = [...docs.keys()].filter(
            (p) =>
              p.split('/').at(-2) === name &&
              where.every(([f, v]) => (docs.get(p) as Record<string, unknown>)[f] === v)
          );
          const ref = (p: string) => ({
            update: async (u: object) => void docs.set(p, { ...docs.get(p), ...u }),
          });
          return { empty: hits.length === 0, docs: hits.map((p) => ({ ref: ref(p) })) };
        },
      };
      return q;
    },
  };
};
vi.mock('../../superhuman/firestore-utils.js', async (orig) => ({
  ...(await orig<object>()),
  getFirestoreDb: () => db(),
}));
vi.mock('../../../utils/firestore-utils.js', async (orig) => ({
  ...(await orig<object>()),
  getFirestoreDb: () => db(),
}));
vi.mock('../../identity/firebase-auth.js', () => ({ getFirebaseUser: vi.fn(async () => null) }));
vi.mock('../quiet-hours.js', async (orig) => ({
  ...(await orig<object>()),
  callQuietHours: async () => ({ quiet: false }),
}));
vi.mock('../llm-content-generator.js', async (orig) => ({
  ...(await orig<object>()),
  generatePersonalizedContent: async () => ({
    text: 'Checking in.',
    ssml: '<speak>Checking in.</speak>',
    reason: 'check-in',
  }),
}));
const twilioCreate = vi.hoisted(() => vi.fn(async () => ({ sid: 'CA_twilio' })));
vi.mock('twilio', () => ({ default: () => ({ calls: { create: twilioCreate } }) }));
const live = vi.hoisted(() => ({ rooms: 0, dispatches: 0, dials: 0 }));
vi.mock('livekit-server-sdk', () => ({
  RoomServiceClient: class {
    async createRoom() {
      live.rooms++;
    }
  },
  AgentDispatchClient: class {
    async createDispatch() {
      live.dispatches++;
    }
  },
  SipClient: class {
    async createSipParticipant() {
      live.dials++;
    }
  },
}));
const claim = vi.hoisted(() => ({ items: [] as unknown[] }));
vi.mock('../../scheduling/due-items.js', () => ({
  claimDueItems: async () => ({
    due: claim.items.length,
    late: 0,
    lateItems: [],
    claimed: claim.items,
  }),
}));

const { scheduleProactiveCall, makeConversationalCall } =
  await import('../conversational-calls.js');
const scheduler = await import('../proactive-call-scheduler.js');
const { executeDueDeferredCalls } = await import('../deferred-calls.js');
const { triggerProactiveOutreach } = await import('../../ceo-coaching/proactive-triggers.js');
const QUIET_CALL = 'Not calling: quiet';
const { gateCrisisSignals } = await import('../../human-transfer/crisis-signals.js');
const { asCrisisCallMe, asOwnCallMe } = await import('../held-call.js');

function crisisRecord(daysAgo: number): void {
  Map.prototype.set.call(docs, `bogle_users/${UID}/crisis_signals/s${docs.size}`, {
    timestamp: new Date(Date.now() - daysAgo * DAY).toISOString(),
    signals: gateCrisisSignals('script'),
  });
}
const rows = () => [...docs.entries()].filter(([p]) => p.includes('/scheduled_calls/'));
const rang = () => twilioCreate.mock.calls.length + live.rooms + live.dispatches + live.dials;
const request = (phoneNumber = OWNER) => ({
  userId: UID,
  phoneNumber,
  message: 'Checking in.',
  ssml: '<speak>Checking in.</speak>',
  personaId: 'ferni',
  reason: 'check-in',
});

const ENV = {
  TWILIO_ACCOUNT_SID: 'AC_test',
  TWILIO_AUTH_TOKEN: 't',
  TWILIO_PHONE_NUMBER: '+15555550100',
  CRISIS_QUIET_HOLDS_OWNER_CALLS: 'on',
};
const LIVE_AGENT = {
  CALL_PROACTIVE_LIVE_AGENT: 'on',
  SIP_TRUNK_ID: 'ST_test',
  LIVEKIT_URL: 'wss://example.livekit.test',
  LIVEKIT_API_KEY: 'k',
  LIVEKIT_API_SECRET: 's',
};

beforeEach(() => {
  docs.clear();
  hook.crisisOnSave = false;
  claim.items = [];
  Object.assign(live, { rooms: 0, dispatches: 0, dials: 0 });
  twilioCreate.mockClear();
  for (const [k, v] of Object.entries(ENV)) vi.stubEnv(k, v);
  docs.set(`bogle_users/${UID}`, { linkedIdentifiers: [`phone:${OWNER}`] });
});
afterEach(() => vi.unstubAllEnvs());

describe('CRISIS_QUIET_HOLDS_OWNER_CALLS: proactive calls', () => {
  it('on: a proactive call to the owner inside the window is not scheduled or dialled', async () => {
    crisisRecord(3);
    expect(await scheduleProactiveCall(request())).toEqual({ success: false, error: QUIET_CALL });
    expect(rows()).toEqual([]);
    expect(rang()).toBe(0);
  });

  it('on: with no crisis, the same call rings once (control)', async () => {
    const result = await scheduleProactiveCall(request());
    expect(result.success).toBe(true);
    expect(twilioCreate).toHaveBeenCalledTimes(1);
  });

  it('on: a call to someone else is decided exactly as with the flag off', async () => {
    crisisRecord(3);
    const on = await scheduleProactiveCall(request(OTHER));
    const onRang = rang();
    vi.stubEnv('CRISIS_QUIET_HOLDS_OWNER_CALLS', 'off');
    const off = await scheduleProactiveCall(request(OTHER));
    expect({ ...on, callId: undefined }).toEqual({ ...off, callId: undefined });
    expect(on.error).not.toBe(QUIET_CALL);
    expect(rang()).toBe(2 * onRang);
  });

  it('on: a crisis after scheduling cancels the Twilio dial', async () => {
    hook.crisisOnSave = true;
    expect(await scheduleProactiveCall(request())).toEqual({ success: false, error: QUIET_CALL });
    expect(rows().map(([, row]) => row.status)).toEqual(['cancelled']);
    expect(twilioCreate).not.toHaveBeenCalled();
  });

  it('on: a crisis after scheduling cancels the live-agent dial', async () => {
    for (const [k, v] of Object.entries(LIVE_AGENT)) vi.stubEnv(k, v);
    hook.crisisOnSave = true;
    expect(await scheduleProactiveCall(request())).toEqual({ success: false, error: QUIET_CALL });
    expect(rows().map(([, row]) => row.status)).toEqual(['cancelled']);
    expect(rang()).toBe(0);
  });

  it('on: with no crisis, the live-agent path rings (control)', async () => {
    for (const [k, v] of Object.entries(LIVE_AGENT)) vi.stubEnv(k, v);
    expect(await scheduleProactiveCall(request())).toMatchObject({ success: true, live: true });
    await vi.waitFor(() => expect(live.dials).toBe(1));
    expect(twilioCreate).not.toHaveBeenCalled();
  });

  const entries: Array<[string, () => Promise<unknown>]> = [
    ['legacy makeConversationalCall', () => makeConversationalCall(request())],
    [
      'proactive-call-scheduler, due now',
      () =>
        scheduler.scheduleProactiveCall({
          userId: UID,
          phoneNumber: OWNER,
          userContext: { name: 'Sam' } as never,
          outreachType: 'check_in' as never,
        }),
    ],
    [
      'deferred-calls job',
      async () => {
        claim.items = [
          { id: 'd1', userId: UID, ref: {}, data: { kind: 'proactive', request: request() } },
        ];
        return executeDueDeferredCalls();
      },
    ],
    [
      'CEO coaching trigger',
      () =>
        triggerProactiveOutreach(UID, OWNER, {
          type: 'win_streak',
          priority: 'low',
          message: 'wins',
          outreachType: 'celebration' as never,
        } as never),
    ],
  ];

  it.each(entries)('on: %s to the owner inside the window does not ring', async (_name, run) => {
    crisisRecord(3);
    await run();
    expect(rang()).toBe(0);
    expect(rows()).toEqual([]);
  });

  it.each(entries)('on: %s with no crisis rings (control)', async (_name, run) => {
    await run();
    expect(rang()).toBe(1);
  });

  it("on: a crisis text's call-me and their own call-me still ring inside the window", async () => {
    crisisRecord(3);
    expect((await scheduleProactiveCall(asCrisisCallMe(request()))).success).toBe(true);
    expect((await scheduleProactiveCall(asOwnCallMe(request()))).success).toBe(true);
    expect(twilioCreate).toHaveBeenCalledTimes(2);
  });

  it('off: a call to the owner inside the window rings as before', async () => {
    vi.stubEnv('CRISIS_QUIET_HOLDS_OWNER_CALLS', 'off');
    crisisRecord(3);
    expect((await scheduleProactiveCall(request())).success).toBe(true);
    expect(twilioCreate).toHaveBeenCalledTimes(1);
  });
});
