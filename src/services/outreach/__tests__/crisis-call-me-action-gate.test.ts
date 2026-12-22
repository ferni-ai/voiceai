/**
 * With UNIFIED_ACTION_GATE on, a call placed with no live session is held while the account
 * has a recent crisis signal (live-safety.ts). A crisis text's own "call me" (held-call.ts
 * asCrisisCallMe) is the exception: it still rings, through the real port
 * (call-user-adapter.ts) down to the SIP dial. The exception is the mark set in code, never
 * the path: the same "call me" without it is held.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/** scheduled_calls rows by call id: the set, then the status updates. */
const calls = new Map<string, Record<string, unknown>>();
const fakeDb = {
  collection: () => ({
    doc: () => ({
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

// The gate's live readers: a crisis signal in the lookback, no minor hold, no erasure.
vi.mock('../../human-transfer/crisis-signals.js', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  hadCrisisWithin: vi.fn(async () => true),
}));
vi.mock('../../../utils/minor-care-background-hold.js', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  backgroundHeld: vi.fn(async () => false),
}));
vi.mock('../../../utils/shared-firestore.js', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  sharedFirestore: () => ({
    collection: () => ({
      doc: () => ({ get: async () => ({ exists: true, data: () => ({}) }) }),
    }),
  }),
}));

vi.mock('twilio', () => ({ default: () => ({ calls: { create: vi.fn() } }) }));

const dials: string[] = [];
vi.mock('livekit-server-sdk', () => ({
  RoomServiceClient: class {
    async createRoom() {}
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

const PHONE = '+15555550123';
const callMe = (crisis: boolean) =>
  callUserAdapter.call({
    userId: 'member-uid',
    phoneNumber: PHONE,
    message: 'Calling like you asked.',
    personaId: 'ferni',
    crisis,
  });
const outcome = async (): Promise<unknown> => {
  const id = [...calls.keys()].at(-1) ?? '';
  await vi.waitFor(() => expect(calls.get(id)?.outcome).toBeDefined());
  return calls.get(id)?.outcome;
};

beforeEach(() => {
  calls.clear();
  dials.length = 0;
  for (const [k, v] of Object.entries(ENV)) vi.stubEnv(k, v);
});
afterEach(() => vi.unstubAllEnvs());

describe('a crisis hold on the action gate (UNIFIED_ACTION_GATE=on, no live session)', () => {
  it('a crisis text\'s "call me" still rings', async () => {
    await callMe(true);
    expect(await outcome()).toBe('live_agent_answered');
    expect(dials).toEqual([PHONE]);
  });

  it('without the crisis mark, the same "call me" is held', async () => {
    await callMe(false);
    expect(await outcome()).toBe('live_agent_failed');
    expect(dials).toEqual([]);
  });
});
