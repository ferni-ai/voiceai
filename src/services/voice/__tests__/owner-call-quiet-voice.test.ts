/**
 * CRISIS_QUIET_HOLDS_OWNER_CALLS on the other dialers that ring the owner: persona-voice calls
 * (voice-call.ts through persona-call-refusal.ts), the two-way conversational call
 * (conversational-call-service.ts, which proactive delivery falls back to when the app's ring
 * does not go out), and the app's ring itself (voip-ring-push.ts). Inside the quiet window a call
 * to the owner's own number does not ring, a reminder's call included (a reminder carries no proof
 * of who set it); a call to someone else does. `askedFor` alone is no exemption.
 *
 * The real dialers, readRecentCrisis and userReach run over an in-memory Firestore; only Twilio
 * (REST and SDK), LiveKit, the stream bridge, Firebase Auth, the APNs transport and the contact
 * search are faked. All records are fictional.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { pathFirestore } from '../../outreach/proactive-channels/__tests__/path-firestore.js';

vi.hoisted(() => {
  Object.assign(process.env, {
    TWILIO_ACCOUNT_SID: 'AC_test',
    TWILIO_AUTH_TOKEN: 'token',
    TWILIO_PHONE_NUMBER: '+12025550100',
    TWILIO_STREAM_WEBHOOK_URL: 'wss://stream.example.test/stream',
    LIVEKIT_URL: 'wss://livekit.example.test',
    LIVEKIT_API_KEY: 'key',
    LIVEKIT_API_SECRET: 'secret',
    CARTESIA_API_KEY: '',
  });
});
const docs = new Map<string, Record<string, unknown>>();
const db = () => pathFirestore(docs as Map<string, never>);
vi.mock('../../superhuman/firestore-utils.js', async (orig) => ({
  ...(await orig<object>()),
  getFirestoreDb: () => db(),
}));
vi.mock('../../../utils/firestore-utils.js', async (orig) => ({
  ...(await orig<object>()),
  getFirestoreDb: () => db(),
}));
vi.mock('../../outreach/firestore-persistence.js', async (orig) => ({
  ...(await orig<object>()),
  getFirestoreClient: () => db(),
}));
vi.mock('../../identity/firebase-auth.js', () => ({ getFirebaseUser: vi.fn(async () => null) }));
const fetchSpy = vi.hoisted(() =>
  vi.fn(async () => new Response('{"sid":"CA1"}', { status: 201 }))
);
vi.stubGlobal('fetch', fetchSpy);
const twilioCreate = vi.hoisted(() => vi.fn(async () => ({ sid: 'CA2' })));
vi.mock('twilio', () => ({ default: () => ({ calls: { create: twilioCreate } }) }));
const createRoom = vi.hoisted(() => vi.fn(async () => ({})));
vi.mock('livekit-server-sdk', () => ({
  RoomServiceClient: class {
    createRoom = createRoom;
  },
}));
vi.mock('../twilio-stream-bridge.js', async () => {
  const { EventEmitter } = await import('events');
  return {
    getTwilioStreamBridge: () => new EventEmitter(),
    generateStreamTwiml: () => '<Response/>',
  };
});
const contacts = vi.hoisted(() => ({ phone: '' }));
vi.mock('../../contacts/contact-relationship-service.js', async (orig) => ({
  ...(await orig<object>()),
  searchContacts: async () => [{ name: 'Me', phone: contacts.phone }],
}));

const { callWithPersonaVoice } = await import('../voice-call.js');
const { makeConversationalCall } = await import('../conversational-call-service.js');
const { deliverOutreach } = await import('../../outreach/delivery/index.js');
const { telephonyExecutor } =
  await import('../../../agents/shared/tool-executors/telephony-executor.js');
const { deliverReminder, reminderFromDoc } = await import('../../scheduling/reminder-scheduler.js');
const { registerVoipToken, sendVoipCoachingRing } = await import('../../voip-ring-push.js');
const QUIET_CALL = 'Not calling: quiet';
const { gateCrisisSignals, QUIET_ONLY_SOURCE } =
  await import('../../human-transfer/crisis-signals.js');

const UID = 'owner-uid-voice';
const OWNER = '+15555550142';
const OTHER = '+15555550199';
const DAY = 24 * 3600_000;

function crisisRecord(uid: string, daysAgo: number, extra: object = {}): void {
  docs.set(`bogle_users/${uid}/crisis_signals/s${docs.size}`, {
    timestamp: new Date(Date.now() - daysAgo * DAY).toISOString(),
    signals: gateCrisisSignals('script'),
    ...extra,
  });
}
const owner = (uid: string) => {
  docs.set(`bogle_users/${uid}`, { linkedIdentifiers: [`phone:${OWNER}`] });
  docs.set(`profiles/${uid}`, { phoneNumber: OWNER, displayName: 'Sam' });
};
const dialled = () =>
  fetchSpy.mock.calls.filter((c: unknown[]) => String(c[0]).endsWith('/Calls.json')).length +
  twilioCreate.mock.calls.length +
  createRoom.mock.calls.length;
const party = { ownerUid: UID, userId: UID };

beforeEach(() => {
  docs.clear();
  fetchSpy.mockClear();
  twilioCreate.mockClear();
  createRoom.mockClear();
  contacts.phone = OWNER;
  vi.stubEnv('CRISIS_QUIET_HOLDS_OWNER_CALLS', 'on');
  owner(UID);
});
afterEach(() => vi.unstubAllEnvs());

describe('CRISIS_QUIET_HOLDS_OWNER_CALLS: persona-voice calls', () => {
  it('on: a persona-voice call to the owner inside the window is refused', async () => {
    crisisRecord(UID, 3);
    expect(await callWithPersonaVoice(OWNER, 'hi', 'ferni', party)).toEqual({
      success: false,
      message: QUIET_CALL,
    });
    expect(dialled()).toBe(0);
  });

  it('on: with no crisis it rings (control)', async () => {
    expect((await callWithPersonaVoice(OWNER, 'hi', 'ferni', party)).success).toBe(true);
    expect(dialled()).toBe(1);
  });

  it('on: askedFor alone does not ring the owner inside the window', async () => {
    crisisRecord(UID, 3);
    const asked = { askedFor: true, ...party };
    expect(await callWithPersonaVoice(OWNER, 'hi', 'ferni', asked)).toMatchObject({
      message: QUIET_CALL,
    });
    expect(dialled()).toBe(0);
  });

  it('on: a call to someone else is decided exactly as with the flag off', async () => {
    crisisRecord(UID, 3);
    const on = await callWithPersonaVoice(OTHER, 'hi', 'ferni', party);
    vi.stubEnv('CRISIS_QUIET_HOLDS_OWNER_CALLS', 'off');
    const off = await callWithPersonaVoice(OTHER, 'hi', 'ferni', party);
    expect(on).toEqual(off);
    expect(on.message).not.toBe(QUIET_CALL);
  });

  it('on: the telephony reachOut tool to an owner-number contact does not ring', async () => {
    vi.stubEnv('OUTBOUND_CONFIRM', 'off'); // outside production only: the tool sends nothing otherwise
    crisisRecord(UID, 3);
    const args = { contact: 'Me', purpose: 'check in', preferredChannel: 'call' };
    await telephonyExecutor.execute('reachOut', args, { userId: UID } as never);
    expect(dialled()).toBe(0);
    docs.clear();
    owner(UID);
    await telephonyExecutor.execute('reachOut', args, { userId: UID } as never);
    expect(dialled()).toBe(1);
  });

  it('on: a reminder call to the owner inside the window is held, whoever created it', async () => {
    crisisRecord(UID, 3);
    const reminder = reminderFromDoc('r1', {
      userId: UID,
      message: 'take the bins out',
      deliveryMethod: 'call',
      deliveryAddress: OWNER,
      scheduledFor: new Date().toISOString(),
      status: 'pending',
      createdBy: 'ferni',
    });
    await deliverReminder(reminder);
    expect(dialled()).toBe(0);
    docs.clear();
    owner(UID);
    await deliverReminder(reminder);
    expect(dialled()).toBe(1);
  });
});

describe('CRISIS_QUIET_HOLDS_OWNER_CALLS: conversational calls', () => {
  const call = (phone = OWNER) =>
    makeConversationalCall({ phone, recipientName: 'Sam', userId: UID, purpose: 'check in' });

  it('on: a conversational call to the owner inside the window is refused', async () => {
    crisisRecord(UID, 3);
    expect(await call()).toMatchObject({ success: false, message: QUIET_CALL, error: 'QUIET' });
    expect(dialled()).toBe(0);
  });

  it('on: with no crisis it rings (control)', async () => {
    expect((await call()).success).toBe(true);
    expect(dialled()).toBeGreaterThan(0);
  });

  it('on: a call to someone else is decided exactly as with the flag off', async () => {
    crisisRecord(UID, 3);
    const on = await call(OTHER);
    const onDialled = dialled();
    vi.stubEnv('CRISIS_QUIET_HOLDS_OWNER_CALLS', 'off');
    const off = await call(OTHER);
    const same = (r: object) => ({
      ...r,
      message: undefined,
      roomName: undefined,
      callSid: undefined,
    });
    expect(same(on)).toEqual(same(off));
    expect(on.success).toBe(true);
    expect(dialled()).toBe(2 * onDialled);
  });

  it("on: proactive delivery's call, when the app ring does not go out, is refused", async () => {
    crisisRecord(UID, 3);
    const out = await deliverOutreach({ userId: UID, channel: 'call', message: 'checking in' });
    expect(out).toMatchObject({ success: false, error: 'QUIET' });
    expect(dialled()).toBe(0);
  });
});

describe('CRISIS_QUIET_HOLDS_OWNER_CALLS: the app ring', () => {
  const TOKEN = 'a'.repeat(64);
  const NOON_UTC = Date.UTC(2026, 11, 19, 20, 0, 0);
  const ring = async (uid: string, env: Record<string, string>) => {
    owner(uid);
    const store = db() as never;
    await registerVoipToken(
      uid,
      {
        platform: 'ios',
        token: TOKEN,
        bundleId: 'com.sethdford.ferni',
        environment: 'production',
        appVersion: '1.0.0',
        optedIn: true,
        focusActive: false,
      },
      store,
      { IOS_VOIP_CALLKIT_RING: 'on' }
    );
    return sendVoipCoachingRing(
      uid,
      {},
      {
        db: store,
        env: { IOS_VOIP_CALLKIT_RING: 'on', ...env },
        config: { p8: 'unused', keyId: 'K', teamId: 'T', topic: 'com.sethdford.ferni' },
        transport: async () => ({ status: 200, body: '' }),
        signProviderJwt: async () => 'jwt',
        now: () => NOON_UTC,
      }
    );
  };

  it('on: a quiet-only record 2 days old holds the ring', async () => {
    crisisRecord('ring-on', 2, { source: QUIET_ONLY_SOURCE });
    const on = { CRISIS_QUIET_HOLDS_OWNER_CALLS: 'on' };
    expect(await ring('ring-on', on)).toEqual({ sent: 0, reason: 'crisis_cooldown' });
  });

  it('on: a crisis 10 days old (inside the 14-day window) holds the ring', async () => {
    crisisRecord('ring-ten', 10);
    const on = { CRISIS_QUIET_HOLDS_OWNER_CALLS: 'on' };
    expect(await ring('ring-ten', on)).toEqual({ sent: 0, reason: 'crisis_cooldown' });
  });

  it('on: with no crisis the ring goes out (control)', async () => {
    const on = { CRISIS_QUIET_HOLDS_OWNER_CALLS: 'on' };
    expect((await ring('ring-clear', on)).sent).toBe(1);
  });

  it('off: the 7-day check decides, as before', async () => {
    crisisRecord('ring-off-recent', 3);
    expect(await ring('ring-off-recent', {})).toEqual({ sent: 0, reason: 'crisis_cooldown' });
    crisisRecord('ring-off-ten', 10);
    expect((await ring('ring-off-ten', {})).sent).toBe(1);
  });
});
