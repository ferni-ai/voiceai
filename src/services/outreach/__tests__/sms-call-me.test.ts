/**
 * A "call me" text (sms-call-me.ts): until 2026-10-25 every one got "Let me
 * call you now..." and no call was placed. Now the reply says only what was
 * done, and with SMS_CALL_ME=on Ferni asks first; a YES places the call through
 * callUserAdapter.call to the account's own verified phone, and to no other number.
 *
 * The second block drives the real Twilio inbound webhook, so the reply that
 * reaches the phone is the one asserted.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { pathFirestore } from '../proactive-channels/__tests__/path-firestore.js';

// The real logger, so the "every log write fails" cases below exercise it.
vi.unmock('../../../utils/safe-logger.js');

const SETH = 'seth-uid';
const PHONE = '+15555550123';
const docs = new Map<string, Record<string, unknown>>();

const adapter = vi.hoisted(() => ({
  verifiedPhone: vi.fn(async (_userId: string): Promise<string | undefined> => undefined),
  call: vi.fn(
    async (_req: unknown): Promise<{ success: boolean; status?: string; error?: string }> => ({
      success: true,
      status: 'initiated',
    })
  ),
}));
vi.mock('../call-user-adapter.js', () => ({ callUserAdapter: adapter }));

vi.mock('../../superhuman/firestore-utils.js', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  getFirestoreDb: () => pathFirestore(docs),
}));
const store = vi.hoisted(() => ({ down: false }));
vi.mock('../../../utils/firestore-utils.js', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  getFirestoreDb: () => (store.down ? null : pathFirestore(docs)),
}));
// The webhook finds the account by its verified phone (sms-sender-account.ts): here the Firebase one.
vi.mock('../../identity/firebase-auth.js', () => {
  const byPhone = vi.fn(async (e164: string) => (e164 === PHONE ? { uid: SETH } : null));
  return { getFirebaseUserByPhone: byPhone, getFirebaseUserByPhoneOrThrow: byPhone };
});
const routed = vi.hoisted(() =>
  vi.fn(async () => ({
    routeDecision: { agentId: 'ferni' },
    shouldInitiateCall: true,
    callNow: true,
  }))
);
vi.mock('../../conversation-thread/inbound-router.js', () => ({ handleInboundSMS: routed }));
vi.mock('../../contacts/optimal-timing.js', () => ({
  findContactByPhone: vi.fn(async () => null),
  markContactResponded: vi.fn(),
}));

const { callMeReply } = await import('../sms-call-me.js');
const { CALL_OFFER, isYesToCall } = await import('../sms-call-offer.js');
const { handleInboundSMSWebhook } = await import('../webhooks/twilio-webhooks.js');

// The exact words that reach the phone.
const CALLING = 'Calling you now.';
const CALL_SCHEDULED = "It's outside your calling hours, so I'll call when they start.";
const NO_CALL = "I'd love to talk. Open Ferni whenever you're ready.";

beforeEach(() => {
  vi.stubEnv('CALL_HOURS_GUARD', 'on'); // prod's setting; SMS_CALL_ME acts only with it
  adapter.verifiedPhone.mockReset().mockResolvedValue(PHONE);
  adapter.call.mockReset().mockResolvedValue({ success: true, status: 'initiated' });
});
afterEach(() => {
  store.down = false;
  vi.unstubAllEnvs();
});

const ASK = { shouldInitiateCall: true, callNow: true };
const CHAT = { shouldInitiateCall: false, callNow: false };
/** One text from Seth's phone, as the webhook hands it over. */
const text = async (body: string, over: { from?: string; crisis?: boolean; to?: string } = {}) =>
  callMeReply(
    { userId: SETH, from: over.from ?? PHONE, text: body, crisis: over.crisis ?? false },
    {
      ...(body.toLowerCase().includes('call me') ? ASK : CHAT),
      routeDecision: { agentId: over.to ?? 'ferni' },
    },
    adapter
  );

describe('callMeReply', () => {
  beforeEach(() => {
    docs.clear();
    vi.stubEnv('SMS_CALL_ME', 'on');
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('flag off: places no call, claims none, and reads and writes nothing', async () => {
    vi.stubEnv('SMS_CALL_ME', 'off');
    expect(await text('call me')).toEqual({ reply: NO_CALL });
    expect(NO_CALL).not.toMatch(/call(ing)? you/i);
    expect(await text('yes')).toBeNull();
    expect(adapter.call).not.toHaveBeenCalled();
    expect(docs.size).toBe(0);
  });

  it('"call me" only asks; the YES rings the verified phone as the routed persona', async () => {
    expect(await text('call me')).toEqual({ reply: CALL_OFFER });
    expect(adapter.call).not.toHaveBeenCalled();
    expect(await text('Yes please', { from: '(555) 555-0123', to: 'maya' })).toEqual({
      reply: CALLING,
      called: 'now',
    });
    expect(adapter.call).toHaveBeenCalledTimes(1);
    expect(adapter.call.mock.calls[0]?.[0]).toMatchObject({
      userId: SETH,
      phoneNumber: PHONE,
      personaId: 'maya',
    });
  });

  it('the stored offer holds no words', async () => {
    await text('call me');
    const [record] = [...docs.values()];
    expect(Object.keys(record ?? {}).sort()).toEqual(['callOfferedAtMs', 'expireAt', 'userId']);
  });

  it('an offer never shortens the life of the shared record (its AI reminder needs three hours)', async () => {
    const before = Date.now();
    await text('call me');
    const [record] = [...docs.values()];
    const expireAt = record?.expireAt as Date;
    expect(expireAt.getTime()).toBeGreaterThanOrEqual(before + 3 * 3_600_000);
  });

  it('the same YES delivered twice at once rings once', async () => {
    await text('call me');
    await Promise.all([text('yes'), text('yes')]);
    expect(adapter.call).toHaveBeenCalledTimes(1);
  });

  it('a YES with no question open is an ordinary text', async () => {
    expect(await text('yes')).toBeNull();
    expect(adapter.call).not.toHaveBeenCalled();
  });

  it('any other text closes the question, so a later "ok" rings nobody', async () => {
    await text('call me');
    expect(await text('actually no, how are you?')).toBeNull();
    expect(await text('ok')).toBeNull();
    expect(adapter.call).not.toHaveBeenCalled();
  });

  it.each([
    [9, 1],
    [11, 0],
  ])('a YES %i minutes later places %i calls', async (minutes, calls) => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-28T18:00:00Z') });
    await text('call me');
    vi.setSystemTime(Date.now() + minutes * 60_000);
    await text('yes');
    expect(adapter.call).toHaveBeenCalledTimes(calls);
  });

  it('a crisis text rings at once, with no question first', async () => {
    expect(await text('call me', { crisis: true })).toEqual({ reply: CALLING, called: 'now' });
    expect(adapter.call.mock.calls[0]?.[0]).toMatchObject({ crisis: true });
  });

  it('flag turned off with a question open: a YES is an ordinary text', async () => {
    await text('call me');
    vi.stubEnv('SMS_CALL_ME', 'off');
    expect(await text('yes')).toBeNull();
  });

  it('without CALL_HOURS_GUARD: no question (a quiet-hours call would never be dialled)', async () => {
    vi.stubEnv('CALL_HOURS_GUARD', 'off');
    expect(await text('call me')).toEqual({ reply: NO_CALL });
  });

  it('deferred by calling hours: says when, not now', async () => {
    adapter.call.mockResolvedValue({ success: true, status: 'scheduled' });
    await text('call me');
    expect(await text('yes')).toEqual({ reply: CALL_SCHEDULED, called: 'later' });
  });

  it.each([
    ['a different number', '+15555559999'],
    ['no verified phone', undefined],
  ])('%s: not offered a call, and a YES gets none', async (_name, verified) => {
    await text('call me');
    adapter.verifiedPhone.mockResolvedValue(verified);
    expect(await text('yes')).toEqual({ reply: NO_CALL });
    expect(await text('call me')).toEqual({ reply: NO_CALL });
    expect(adapter.call).not.toHaveBeenCalled();
  });

  it('the call is refused or throws: says no call was placed', async () => {
    adapter.call.mockResolvedValueOnce({ success: false, error: 'Not calling: held' });
    await text('call me');
    expect(await text('yes')).toEqual({ reply: NO_CALL });
    adapter.call.mockRejectedValueOnce(new Error('sip down'));
    await text('call me');
    expect(await text('yes')).toEqual({ reply: NO_CALL });
  });

  it('the record cannot be reached: nothing is asked, and a YES is an ordinary text', async () => {
    store.down = true;
    expect(await text('call me')).toEqual({ reply: NO_CALL });
    expect(await text('yes')).toBeNull();
    expect(adapter.call).not.toHaveBeenCalled();
  });
});

describe('isYesToCall', () => {
  it.each(['yes', 'YES!', 'Yep', 'ok', 'sure, call me', 'yes please', 'go ahead', 'Yes 👍'])(
    '%s: yes',
    (words) => expect(isYesToCall(words)).toBe(true)
  );
  it.each(['no', 'sure 🙄', 'yes but later', 'ok thanks', "ok I'm busy", 'yesterday', 'not now'])(
    '%s: not a yes',
    (words) => expect(isYesToCall(words)).toBe(false)
  );
});

describe('Twilio inbound webhook, a "call me" text', () => {
  beforeEach(() => {
    docs.clear();
    vi.stubEnv('SKIP_TWILIO_VALIDATION', 'true');
    vi.stubEnv('NODE_ENV', 'test');
    vi.stubEnv('LOG_HASH_SECRET', 'test-hash-secret');
    routed.mockClear();
  });
  const inbound = (body = 'call me') =>
    handleInboundSMSWebhook({
      MessageSid: `SM${Math.random()}`,
      Body: body,
      From: PHONE,
      To: '+15555550000',
      NumMedia: '0',
      AccountSid: 'AC1',
    } as never);

  it('flag off: the reply no longer says "Let me call you now"', async () => {
    vi.stubEnv('SMS_CALL_ME', 'off');
    const res = await inbound();
    expect(routed).toHaveBeenCalledTimes(1);
    expect(res.twiml).toContain('Open Ferni whenever'); // TwiML escapes the apostrophe
    expect(res.twiml).not.toMatch(/call you now/i);
    expect(adapter.call).not.toHaveBeenCalled();
  });

  it('flag on, an ask to talk that is not a whole-text call ask: honest reply, no call', async () => {
    vi.stubEnv('SMS_CALL_ME', 'on');
    routed.mockResolvedValueOnce({
      routeDecision: { agentId: 'ferni' },
      shouldInitiateCall: true,
      callNow: false,
    });
    const res = await inbound();
    expect(res.twiml).toContain('Open Ferni whenever');
    expect(adapter.call).not.toHaveBeenCalled();
  });

  it('flag on: "call me" is answered with the question, and the YES places the call', async () => {
    vi.stubEnv('SMS_CALL_ME', 'on');
    expect((await inbound()).twiml).toContain(CALL_OFFER);
    expect(adapter.call).not.toHaveBeenCalled();
    routed.mockResolvedValueOnce({
      routeDecision: { agentId: 'ferni' },
      shouldInitiateCall: false,
      callNow: false,
    });
    const res = await inbound('Yes');
    expect(adapter.call).toHaveBeenCalledTimes(1);
    expect(res).toMatchObject({ called: 'now', twiml: expect.stringContaining(CALLING) });
  });
});

describe('Twilio inbound webhook, while every log write fails', () => {
  const inbound = (signature?: string) =>
    handleInboundSMSWebhook(
      {
        MessageSid: `SM${Math.random()}`,
        Body: 'call me',
        From: PHONE,
        To: '+15555550000',
        NumMedia: '0',
        AccountSid: 'AC1',
      } as never,
      signature,
      signature ? 'https://app.ferni.example/x' : undefined
    );
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('a log line that throws never changes the reply: same TwiML as with logging working', async () => {
    docs.clear();
    vi.stubEnv('SKIP_TWILIO_VALIDATION', 'true');
    vi.stubEnv('NODE_ENV', 'test');
    vi.stubEnv('LOG_HASH_SECRET', 'test-hash-secret');
    vi.stubEnv('SMS_CALL_ME', 'off');
    const working = await inbound();
    vi.spyOn(process.stderr, 'write').mockImplementation(() => {
      throw new Error('EPIPE');
    });
    const failing = await inbound();
    expect(process.stderr.write).toHaveBeenCalled();
    expect(failing).toEqual(working);
    expect(failing.twiml).toContain('Open Ferni whenever');
  });

  it('an unsigned text is still refused cleanly, not thrown, when its warn line fails', async () => {
    vi.stubEnv('SKIP_TWILIO_VALIDATION', 'false');
    vi.spyOn(process.stderr, 'write').mockImplementation(() => {
      throw new Error('EPIPE');
    });
    await expect(inbound()).resolves.toEqual({ success: false });
    expect(process.stderr.write).toHaveBeenCalled();
  });

  it('a contact lookup or route that rejects with a value with no string form gives the same reply as an ordinary error', async () => {
    docs.clear();
    vi.stubEnv('SKIP_TWILIO_VALIDATION', 'true');
    vi.stubEnv('NODE_ENV', 'test');
    vi.stubEnv('LOG_HASH_SECRET', 'test-hash-secret');
    vi.stubEnv('SMS_CALL_ME', 'off');
    const { findContactByPhone } = await import('../../contacts/optimal-timing.js');
    const fail = async (value: unknown) => {
      vi.mocked(findContactByPhone).mockRejectedValueOnce(value);
      routed.mockRejectedValueOnce(value);
      return inbound();
    };
    const ordinary = await fail(new Error('down'));
    const exotic = await fail(Object.create(null));
    expect(exotic).toEqual(ordinary);
    expect(exotic.success).toBe(true);
  });
});
