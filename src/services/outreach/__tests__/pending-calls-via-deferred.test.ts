/**
 * PENDING_CALLS_VIA_DEFERRED on the real call paths: a proactive call that can't ring now waits in
 * deferred_calls and the per-minute job (executeDueDeferredCalls) places it, through
 * scheduleProactiveCall again. Off, it is a 'pending' scheduled_calls row, which nothing dials.
 * A call that rang busy or unanswered is 'failed' and never redialled, whatever the number.
 * Harness: call-hours-paths.test.ts, plus Twilio and row updates by collection group.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeFirestore, type Row } from '../../scheduling/__tests__/fake-firestore.js';

let rows: Row[] = [];
const docs: Record<string, Record<string, unknown>> = {};
type Query = ReturnType<ReturnType<typeof fakeFirestore>['collectionGroup']>;
// updateCallStatus and the status callback update the row a collection-group query found.
const updatable = (q: Query): Query => ({
  where: (f, op, v) => updatable(q.where(f, op, v)),
  orderBy: (f) => updatable(q.orderBy(f)),
  limit: (n) => updatable(q.limit(n)),
  get: async () => {
    const snap = await q.get();
    const found = snap.docs.map((d) => ({
      ...d,
      ref: { ...d.ref, update: async (p: object) => Object.assign(d.ref._row.data, p) },
    }));
    return { ...snap, docs: found };
  },
});
const db = () => {
  const base = fakeFirestore(rows);
  return {
    ...base,
    collectionGroup: (c: string) => updatable(base.collectionGroup(c)),
    collection: (name: string) => ({
      doc: (id: string) => ({
        ...base.collection().doc(id),
        get: async () => ({ exists: !!docs[`${name}/${id}`], data: () => docs[`${name}/${id}`] }),
      }),
    }),
  };
};
vi.mock('../../superhuman/firestore-utils.js', () => ({ getFirestoreDb: () => db() }));
const contactInfo = vi.fn(async (_id: string) => ({ timezone: 'America/New_York' }));
vi.mock('../user-contact.js', () => ({ getUserContactInfo: contactInfo }));

const createRoom = vi.fn(async () => ({}));
const createSipParticipant = vi.fn(async () => ({ participantId: 'PA_1' }));
vi.mock('livekit-server-sdk', () => ({
  RoomServiceClient: class {
    createRoom = createRoom;
    listParticipants = vi.fn(async () => [{ kind: 4 }]); // the agent is in (agent-join.ts)
  },
  AgentDispatchClient: class {
    createDispatch = vi.fn(async () => ({}));
  },
  SipClient: class {
    createSipParticipant = createSipParticipant;
  },
}));
// The real package with llm and log stubbed: callOnBehalf names its caller through personas -> audio.
vi.mock('@livekit/agents', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@livekit/agents')>()),
  llm: { tool: (config: Record<string, unknown>) => config },
  log: () => ({ debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() }),
}));
vi.mock('../../../memory/entity-store/integration.js', () => ({
  isEntityStoreReady: () => false,
  findContactForTelephony: vi.fn(),
}));
vi.mock('../../contacts/contact-relationship-service.js', () => ({
  searchContacts: vi.fn(async () => []),
  upsertContact: vi.fn(async () => undefined),
}));
vi.mock('../../global-services.js', () => ({ getGlobalServicesSync: () => null }));
const create = vi.fn(async (_call: Record<string, unknown>): Promise<{ sid: string }> => {
  throw new Error('twilio: 503');
});
vi.mock('twilio', () => ({ default: () => ({ calls: { create } }) }));

process.env.LIVEKIT_URL = 'wss://example.livekit.cloud';
process.env.LIVEKIT_API_KEY = 'k';
process.env.LIVEKIT_API_SECRET = 's';
process.env.SIP_TRUNK_ID = 'ST_test';
process.env.TWILIO_ACCOUNT_SID = 'AC_test';
process.env.TWILIO_AUTH_TOKEN = 't';
process.env.TWILIO_PHONE_NUMBER = '+12125550199';

const { executeDueDeferredCalls } = await import('../deferred-calls.js');
const { handleCallStatusUpdate, scheduleProactiveCall } =
  await import('../conversational-calls.js');
const { callUserAdapter } = await import('../call-user-adapter.js');

const TEN_AM_LA = new Date('2026-10-13T17:00:00Z'); // Tue 10:00 in Los Angeles
const ELEVEN_PM_LA = new Date('2026-10-14T06:00:00Z'); // Tue 23:00 in Los Angeles
const MIN = 60 * 1000;
const at = (base: Date, minutes: number) => new Date(base.getTime() + minutes * MIN);
const deferred = () => rows.filter((r) => r.collection === 'deferred_calls');
const scheduled = () => rows.filter((r) => r.collection === 'scheduled_calls');
const request = {
  userId: 'u1',
  phoneNumber: '+12125550100',
  message: 'Thinking of you',
  ssml: '<speak>Thinking of you</speak>',
  personaId: 'ferni',
  reason: 'thinking_of_you',
};
const callMe = {
  userId: 'u1',
  phoneNumber: '+12125550100',
  message: 'You texted',
  personaId: 'ferni',
};
const answersAs = (sid: string) => create.mockResolvedValueOnce({ sid });
const twilioSays = (CallStatus: string, CallSid = 'CA_1') =>
  handleCallStatusUpdate({ CallSid, CallStatus } as never);

beforeEach(() => {
  rows = [];
  for (const k of Object.keys(docs)) delete docs[k];
  vi.clearAllMocks();
  contactInfo.mockReset();
  contactInfo.mockResolvedValue({ timezone: 'America/Los_Angeles' });
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(TEN_AM_LA);
  process.env.PENDING_CALLS_VIA_DEFERRED = 'on';
});
afterEach(() => {
  vi.useRealTimers();
  delete process.env.PENDING_CALLS_VIA_DEFERRED;
  delete process.env.CALL_HOURS_GUARD;
});

describe('a dial that throws before anything rings', () => {
  it('waits 10 minutes in deferred_calls, then the job dials it again', async () => {
    expect(await scheduleProactiveCall(request)).toMatchObject({ success: false });
    const [row] = scheduled();
    const [retry] = deferred();
    expect(row.data).toMatchObject({ status: 'deferred', attempts: 1, deferredAs: retry.id });
    expect(retry.data).toMatchObject({ kind: 'proactive', status: 'pending' });
    expect(retry.data.scheduledFor).toBe(at(TEN_AM_LA, 10).toISOString());
    expect(retry.data.request).toMatchObject({ ...request, attempts: 1, ssml: row.data.ssml });

    vi.setSystemTime(at(TEN_AM_LA, 9));
    expect(await executeDueDeferredCalls()).toMatchObject({ due: 0 });
    expect(create).toHaveBeenCalledTimes(1);
    answersAs('CA_2');
    vi.setSystemTime(at(TEN_AM_LA, 11));
    expect(await executeDueDeferredCalls()).toMatchObject({ due: 1, placed: 1 });
    expect(create).toHaveBeenCalledTimes(2);
    expect(scheduled()[1].data).toMatchObject({ status: 'in_progress', twilioSid: 'CA_2' });
  });

  it('three failed dials, 10 then 30 minutes apart, end it: failed, nothing left waiting', async () => {
    await scheduleProactiveCall(request);
    vi.setSystemTime(at(TEN_AM_LA, 11));
    await executeDueDeferredCalls();
    expect(scheduled()[1].data).toMatchObject({ status: 'deferred', attempts: 2 });
    expect(deferred()[1].data.scheduledFor).toBe(at(TEN_AM_LA, 41).toISOString());
    vi.setSystemTime(at(TEN_AM_LA, 42));
    await executeDueDeferredCalls();
    expect(create).toHaveBeenCalledTimes(3);
    expect(scheduled()[2].data).toMatchObject({
      status: 'failed',
      attempts: 3,
      outcome: 'max_attempts_reached',
    });
    expect(deferred().filter((d) => d.data.status === 'pending')).toHaveLength(0);
  });

  it('a retry is SSML-enhanced once: the second dial says what the first one would have', async () => {
    await scheduleProactiveCall(request);
    vi.setSystemTime(at(TEN_AM_LA, 11));
    await executeDueDeferredCalls();
    const [first, second] = scheduled();
    expect(second.data.ssml).toBe(first.data.ssml);
    expect(create.mock.calls[1][0].twiml).toBe(create.mock.calls[0][0].twiml);
  });

  it('the retry is checked again when it dials: past calling hours it waits, never rings', async () => {
    process.env.CALL_HOURS_GUARD = 'on';
    vi.setSystemTime(new Date('2026-10-14T03:15:00Z')); // Tue 20:15 in Los Angeles, in hours
    await scheduleProactiveCall(request);
    expect(deferred()).toHaveLength(1);
    vi.setSystemTime(new Date('2026-10-14T03:31:00Z')); // 20:31, past 20:30
    await executeDueDeferredCalls(); // the guard holds it again, as a new deferral
    expect(create).toHaveBeenCalledTimes(1);
    expect(deferred()[1].data.scheduledFor).toBe('2026-10-14T16:00:00.000Z'); // Wed 09:00
  });

  it('their own "call me" stays theirs when retried (askedFor: a pause does not stop it)', async () => {
    await callUserAdapter.call(callMe);
    expect(deferred()[0].data.request).toMatchObject({ askedFor: true, attempts: 1 });
  });

  it('a crisis text\'s "call me" whose dial throws: failed, nothing waits', async () => {
    await callUserAdapter.call({ ...callMe, crisis: true });
    expect(create).toHaveBeenCalledTimes(1);
    expect(scheduled()[0].data).toMatchObject({
      status: 'failed',
      attempts: 1,
      outcome: 'crisis_call_me_not_retried',
    });
    expect(deferred()).toHaveLength(0);
  });
});

describe('Twilio says the call did not connect', () => {
  beforeEach(() => {
    answersAs('CA_1');
  });

  // Ferni never redials on its own (call-retry.ts): the member's own number too.
  for (const status of ['busy', 'no-answer', 'failed', 'canceled']) {
    it(`${status}: failed with Twilio's outcome, never redialled, no deferred_calls row`, async () => {
      await scheduleProactiveCall(request);
      await twilioSays(status);
      expect(scheduled()[0].data).toMatchObject({ status: 'failed', outcome: status });
      expect(deferred()).toHaveLength(0);
      vi.setSystemTime(at(TEN_AM_LA, 60));
      await executeDueDeferredCalls();
      expect(create).toHaveBeenCalledTimes(1);
    });
  }

  it('a call to a contact is never redialled: failed, nothing waits', async () => {
    await scheduleProactiveCall({ ...request, toContact: true });
    await twilioSays('busy');
    expect(scheduled()[0].data).toMatchObject({ status: 'failed', outcome: 'busy' });
    expect(deferred()).toHaveLength(0);
  });

  it('their crisis "call me" that rang busy: failed, never redialled', async () => {
    await callUserAdapter.call({ ...callMe, crisis: true });
    await twilioSays('busy');
    expect(scheduled()[0].data).toMatchObject({ status: 'failed', outcome: 'busy' });
    expect(deferred()).toHaveLength(0);
  });

  it('answered: completed, no retry', async () => {
    await scheduleProactiveCall(request);
    await handleCallStatusUpdate({ CallSid: 'CA_1', CallStatus: 'completed', AnsweredBy: 'human' });
    expect(scheduled()[0].data).toMatchObject({ status: 'completed', outcome: 'answered' });
    expect(deferred()).toHaveLength(0);
  });
});

describe('a call that is due later', () => {
  it('a future start time waits in deferred_calls, then rings once when due', async () => {
    const result = await scheduleProactiveCall({ ...request, scheduledFor: at(TEN_AM_LA, 120) });
    expect(result).toMatchObject({ success: true, status: 'scheduled', callId: deferred()[0].id });
    expect(scheduled()).toHaveLength(0);
    expect(create).not.toHaveBeenCalled();
    answersAs('CA_1');
    vi.setSystemTime(at(TEN_AM_LA, 121));
    expect(await executeDueDeferredCalls()).toMatchObject({ due: 1, placed: 1 });
    expect(create).toHaveBeenCalledTimes(1);
  });

  it('QUIET_HOURS_UNIFIED, guard off: at 11pm it waits for 8:00 there, then rings', async () => {
    process.env.QUIET_HOURS_UNIFIED = 'on';
    docs['bogle_users/u1'] = { outreachPreferences: { timezone: 'America/Los_Angeles' } };
    vi.setSystemTime(ELEVEN_PM_LA);
    try {
      expect(await scheduleProactiveCall(request)).toMatchObject({ status: 'scheduled' });
      expect(scheduled()).toHaveLength(0);
      expect(deferred()[0].data.scheduledFor).toBe('2026-10-14T15:00:00.000Z'); // Wed 08:00
      answersAs('CA_1');
      vi.setSystemTime(new Date('2026-10-14T15:01:00Z'));
      expect(await executeDueDeferredCalls()).toMatchObject({ due: 1, placed: 1 });
      expect(create).toHaveBeenCalledTimes(1);
    } finally {
      delete process.env.QUIET_HOURS_UNIFIED;
    }
  });
});

describe('flag off: as before', () => {
  beforeEach(() => {
    delete process.env.PENDING_CALLS_VIA_DEFERRED;
  });

  it('a dial that throws leaves a pending row with no retry options, and nothing waits', async () => {
    await scheduleProactiveCall(request);
    expect(scheduled()[0].data).toMatchObject({ status: 'pending', attempts: 1 });
    expect(scheduled()[0].data).not.toHaveProperty('retry');
    expect(deferred()).toHaveLength(0);
  });

  it('busy: pending; canceled: left as it was', async () => {
    answersAs('CA_1');
    answersAs('CA_2');
    await scheduleProactiveCall(request);
    await scheduleProactiveCall(request);
    await twilioSays('busy', 'CA_1');
    await twilioSays('canceled', 'CA_2');
    expect(scheduled()[0].data).toMatchObject({ status: 'pending', outcome: 'busy' });
    expect(scheduled()[1].data).toMatchObject({ status: 'in_progress' });
    expect(scheduled()[1].data).not.toHaveProperty('outcome');
    expect(deferred()).toHaveLength(0);
  });

  it('a future start time is a pending row, as before', async () => {
    await scheduleProactiveCall({ ...request, scheduledFor: at(TEN_AM_LA, 120) });
    expect(scheduled()[0].data).toMatchObject({ status: 'pending' });
    expect(deferred()).toHaveLength(0);
  });
});
