/**
 * With UNIFIED_ACTION_GATE on, a call placed with no live session is held while the account
 * has a recent crisis signal or a minor hold (live-safety.ts). A member's own "call me" is
 * the exception: a callUser dial to the verified phone on their account still rings, through
 * the real port (call-user-adapter.ts) down to the SIP dial. The number decides, never a
 * mark: the same "call me" to any other number is held, and an erasure holds them all.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/** scheduled_calls rows by call id: the set, then the status updates. */
const calls = new Map<string, Record<string, unknown>>();
const fakeDb = {
  collection: () => ({
    doc: () => ({
      // The account record: the verified phone, as linkPhoneToProfile links it.
      get: async () => ({
        exists: true,
        data: () => ({ linkedIdentifiers: ['phone:+15555550123'] }),
      }),
      collection: () => ({
        doc: (id: string) => ({
          set: async (d: Record<string, unknown>) => void calls.set(id, { ...d }),
        }),
      }),
    }),
  }),
  collectionGroup: () => ({
    where: (_field: string, _op: string, id: string) => ({
      limit: () => ({
        get: async () => {
          if (!calls.has(id)) return { empty: true, docs: [] };
          const update = async (u: Record<string, unknown>) =>
            void calls.set(id, { ...calls.get(id), ...u });
          return { empty: false, docs: [{ ref: { update } }] };
        },
      }),
    }),
  }),
};
vi.mock('../../superhuman/firestore-utils.js', () => ({ getFirestoreDb: () => fakeDb }));
vi.mock('../quiet-hours.js', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  callQuietHours: async () => ({ quiet: false }),
}));
vi.mock('../../identity/firebase-auth.js', () => ({ getFirebaseUser: vi.fn() }));
vi.mock('../user-reach.js', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  userReach: vi.fn(async () => ({ phone: '+15555550123' })),
}));

// The gate's live readers: a crisis signal in the lookback; each row sets the minor hold and
// the erasure mark. The user record links the verified phone, as linkPhoneToProfile writes it.
const reads = vi.hoisted(() => ({ crisis: true, minor: false, erasing: false }));
vi.mock('../../safety/recent-crisis.js', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  readRecentCrisis: vi.fn(async () =>
    reads.crisis ? { state: 'crisis', crises: [] } : { state: 'none' }
  ),
}));
vi.mock('../../../utils/minor-care-background-hold.js', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  backgroundHeld: vi.fn(async () => reads.minor),
}));
vi.mock('../../../utils/shared-firestore.js', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  sharedFirestore: () => ({
    collection: () => ({
      doc: () => ({
        get: async () => ({
          exists: true,
          data: () => ({ linkedIdentifiers: ['phone:+15555550123'], erasing: reads.erasing }),
        }),
      }),
    }),
  }),
}));

vi.mock('twilio', () => ({ default: () => ({ calls: { create: vi.fn() } }) }));

const dials: string[] = [];
vi.mock('livekit-server-sdk', () => ({
  RoomServiceClient: class {
    async createRoom() {}
    // The phone agent's line screen: a person picked up (self-call.ts ANSWERED_BY)
    async listParticipants() {
      return [{ attributes: { 'ferni.answeredBy': 'human' } }];
    }
    async deleteRoom() {}
  },
  AgentDispatchClient: class {
    async createDispatch() {}
  },
  SipClient: class {
    async createSipParticipant(_trunk: string, phone: string) {
      dials.push(phone);
    }
  },
}));

const ENV: Record<string, string> = {
  LIVEKIT_URL: 'wss://example.livekit.cloud',
  LIVEKIT_API_KEY: 'k',
  LIVEKIT_API_SECRET: 's',
  SIP_TRUNK_ID: 'ST_test',
  DISPATCH_SIGNING_SECRET: 'dispatch-signing-test',
  TWILIO_ACCOUNT_SID: 'AC_test',
  TWILIO_AUTH_TOKEN: 't',
  TWILIO_PHONE_NUMBER: '+15555550100',
  CALL_USER_LIVE_AGENT: 'on',
  UNIFIED_ACTION_GATE: 'on',
};

const { callUserAdapter } = await import('../call-user-adapter.js');
const { dialGatedSipParticipant } = await import('../delivery/index.js');
const { placeSelfCall } = await import('../proactive-channels/self-call.js');
const { scheduleProactiveCall } = await import('../conversational-calls.js');
const { movingToPhone } = await import('../live-agent-call.js');
type PhoneMove = Parameters<typeof movingToPhone>[0];

const PHONE = '+15555550123';
const callMe = (phoneNumber: string) =>
  callUserAdapter.call({
    userId: 'member-uid',
    phoneNumber,
    message: 'Calling like you asked.',
    personaId: 'ferni',
  });
const outcome = async (): Promise<unknown> => {
  const id = [...calls.keys()].at(-1) ?? '';
  await vi.waitFor(() => expect(calls.get(id)?.outcome).toBeDefined());
  return calls.get(id)?.outcome;
};

beforeEach(() => {
  calls.clear();
  dials.length = 0;
  reads.crisis = true;
  reads.minor = false;
  reads.erasing = false;
  for (const [k, v] of Object.entries(ENV)) vi.stubEnv(k, v);
});
afterEach(() => vi.unstubAllEnvs());

describe('a crisis hold on the action gate (UNIFIED_ACTION_GATE=on, no live session)', () => {
  it('a "call me" to the member\'s own verified number still rings', async () => {
    await callMe(PHONE);
    expect(await outcome()).toBe('live_agent_answered');
    expect(dials).toEqual([PHONE]);
  });

  it('so does one with a minor hold on the account as well', async () => {
    reads.minor = true;
    await callMe(PHONE);
    expect(await outcome()).toBe('live_agent_answered');
    expect(dials).toEqual([PHONE]);
  });

  it('their own "call me" from a crisis text still rings', async () => {
    await callUserAdapter.call({
      userId: 'member-uid',
      phoneNumber: PHONE,
      message: 'Calling like you asked.',
      personaId: 'ferni',
      crisis: true,
    });
    expect(await outcome()).toBe('live_agent_answered');
    expect(dials).toEqual([PHONE]);
  });

  it("an erasure holds even the member's own number", async () => {
    reads.erasing = true;
    await callMe(PHONE);
    expect(await outcome()).toBe('live_agent_failed');
    expect(dials).toEqual([]);
  });
});

describe('the SIP dial gateway decides by the number it dials (UNIFIED_ACTION_GATE=on)', () => {
  const dial = async (phone: string, gate: Parameters<typeof dialGatedSipParticipant>[1]) =>
    dialGatedSipParticipant(
      {
        livekitUrl: 'wss://example.livekit.cloud',
        livekitApiKey: 'k',
        livekitApiSecret: 's',
        trunkId: 'ST_test',
        phone,
        roomName: 'room-1',
        options: {},
        userId: 'member-uid',
      },
      gate
    ).then(
      () => 'rang',
      (e: Error) => e.message
    );
  const CRISIS_HOLD =
    'Nothing was sent: outbound actions are paused while we focus on your safety.';

  it("a callUser dial to the member's own number rings, in any spelling", async () => {
    expect(await dial('(555) 555-0123', { toolId: 'callUser' })).toBe('rang');
  });

  it('a callUser dial to any other number is held', async () => {
    expect(await dial('+15555550199', { toolId: 'callUser' })).toBe(CRISIS_HOLD);
    expect(dials).toEqual([]);
  });

  it('a dial of any other kind to the own number is held', async () => {
    expect(await dial(PHONE, undefined)).toBe(CRISIS_HOLD);
    expect(await dial(PHONE, { toolId: 'callOnBehalf' })).toBe(CRISIS_HOLD);
    expect(dials).toEqual([]);
  });

  it('a caller claiming the exemption is never believed', async () => {
    const claimed = { speakerVerified: true, actorKind: 'owner', ownNumberCall: true } as const;
    expect(await dial('+15555550199', { toolId: 'callUser', safety: claimed })).toBe(CRISIS_HOLD);
    expect(dials).toEqual([]);
  });
});

describe("Ferni's own calls to the member's number keep both holds (UNIFIED_ACTION_GATE=on)", () => {
  const checkIn = { kind: 'planned_checkin', reason: 'Checking in.', sourceId: 'tick-1' } as const;
  // A member per row: the gate's per-member call budget never decides a row.
  let rows = 0;
  const member = (): string => `own-${(rows += 1)}`;

  it('a scheduled check-in to their own number is held on a crisis signal', async () => {
    vi.stubEnv('CALL_PROACTIVE_LIVE_AGENT', 'on');
    await scheduleProactiveCall({
      userId: member(),
      phoneNumber: PHONE,
      message: 'Just checking in.',
      ssml: '<speak>Just checking in.</speak>',
      reason: 'check_in',
      personaId: 'ferni',
    });
    expect(await outcome()).toBe('live_agent_failed');
    expect(dials).toEqual([]);
  });

  it('a scheduled call that only says it was asked for is held on a crisis signal', async () => {
    await scheduleProactiveCall({
      userId: member(),
      phoneNumber: PHONE,
      message: 'Calling like you asked.',
      ssml: '<speak>Calling like you asked.</speak>',
      reason: 'user_requested_call',
      personaId: 'ferni',
    });
    expect(await outcome()).toBe('live_agent_failed');
    expect(dials).toEqual([]);
  });

  it('a proactive check-in dial to their own number is held on a crisis signal', async () => {
    expect(await placeSelfCall(member(), PHONE, checkIn)).toBe('failed');
    expect(dials).toEqual([]);
  });

  it('and on a minor hold alone', async () => {
    reads.crisis = false;
    reads.minor = true;
    expect(await placeSelfCall(member(), PHONE, checkIn)).toBe('failed');
    expect(dials).toEqual([]);
  });

  it('with neither hold the same check-in rings', async () => {
    reads.crisis = false;
    expect(await placeSelfCall(member(), PHONE, checkIn)).toBe('answered');
    expect(dials).toEqual([PHONE]);
  });

  it('a trigger naming the call as theirs in words is not believed', async () => {
    const worded = { ...checkIn, reason: 'user_requested_call' };
    expect(await placeSelfCall(member(), PHONE, worded)).toBe('failed');
    expect(dials).toEqual([]);
  });
});

describe('a call moved to the phone keeps both holds unless it is their own call me (UNIFIED_ACTION_GATE=on)', () => {
  const moveDial = {
    kind: 'promise',
    reason: 'Moving us to the phone.',
    sourceId: 'call-1',
  } as const;
  const moved = { ...moveDial, callMove: true, movedFrom: 'app-call-1' };
  // A member per row: the gate's per-member call budget never decides a row.
  let rows = 0;
  const member = (): string => `move-${(rows += 1)}`;
  const callMeMove = async (userId: string): Promise<unknown> => {
    const placed = await callUserAdapter.call({
      userId,
      phoneNumber: PHONE,
      message: 'Moving us to the phone.',
      personaId: 'ferni',
      handover: { conversationId: 'app-call-1' },
    });
    return (placed as { dial?: Promise<unknown> }).dial;
  };

  it('their own "call me" moved to the phone rings on a crisis signal', async () => {
    expect(await callMeMove(member())).toBe('answered');
    expect(dials).toEqual([PHONE]);
  });

  it('and on a minor hold alone', async () => {
    reads.crisis = false;
    reads.minor = true;
    expect(await callMeMove(member())).toBe('answered');
    expect(dials).toEqual([PHONE]);
  });

  it('an unmarked call moved to their own number is held on a crisis signal', async () => {
    const userId = member();
    const move: PhoneMove = {
      userId,
      conversationId: 'app-call-1',
    };
    await movingToPhone(move, async () =>
      scheduleProactiveCall({
        userId,
        phoneNumber: PHONE,
        message: 'Moving us to the phone.',
        ssml: '<speak>Moving us to the phone.</speak>',
        reason: 'user_requested_call',
        personaId: 'ferni',
      })
    );
    expect(await move.dial).toBe('failed');
    expect(dials).toEqual([]);
  });

  it('a move dial to their own number is held on a crisis signal', async () => {
    expect(await placeSelfCall(member(), PHONE, moved)).toBe('failed');
    expect(dials).toEqual([]);
  });

  it('and on a minor hold alone', async () => {
    reads.crisis = false;
    reads.minor = true;
    expect(await placeSelfCall(member(), PHONE, moved)).toBe('failed');
    expect(dials).toEqual([]);
  });

  it('with neither hold the same move dial rings', async () => {
    reads.crisis = false;
    expect(await placeSelfCall(member(), PHONE, moved)).toBe('answered');
    expect(dials).toEqual([PHONE]);
  });
});
