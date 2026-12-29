/**
 * SMS_REPLY through the real inbound webhook and router: what goes back to Twilio, what the
 * thread keeps, and what the next reply sees. Storage, the sender lookup, the crisis read and
 * the readers are fakes. Fictional people only.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const PHONE = '+15555550142';
const kept = vi.hoisted(() => [] as Array<{ role: string; content: string }>);
const stored = vi.hoisted(() => ({ thread: null as unknown, messages: [] as unknown[] }));
vi.mock('../../../conversation-thread/thread-persistence.js', () => ({
  saveThread: async () => undefined,
  loadThread: async () => null,
  loadActiveThread: async () => stored.thread,
  saveMessage: async (_u: string, m: { role: string; content: string }) => void kept.push(m),
  loadMessages: async () => stored.messages,
}));
vi.mock('../../conversation-context-bridge.js', () => ({
  getConversationBridgeContext: async () => null,
}));
vi.mock('../../../identity/firebase-auth.js', async (orig) => ({
  ...(await orig<object>()),
  getFirebaseUserByPhoneOrThrow: async (e164: string) =>
    e164 === PHONE ? { uid: 'uid-sam' } : null,
}));
vi.mock('../../proactive-channels/sms-replies.js', () => ({
  handleProactiveSmsReply: async () => null,
}));
vi.mock('../../../contacts/optimal-timing.js', () => ({
  findContactByPhone: async () => null,
  markContactResponded: vi.fn(),
}));
const gate = vi.hoisted(() => ({ action: 'pass' as 'pass' | 'replace' }));
vi.mock('../../../../agents/personas/crisis-gate-text.js', () => ({
  readTypedMessageForCrisis: async (message: string) => ({
    action: gate.action,
    message,
    reply: 'x',
  }),
}));
const generate = vi.hoisted(() =>
  vi.fn(async (_system: string, _contents: string) => 'Biscuit in the rain, classic.')
);
vi.mock('../sms-reply-reads.js', () => ({
  defaultSmsReplyReads: {
    refusal: async () => null,
    lastCrisisAt: async () => undefined,
    recall: async () => ({ note: null, count: 0 }),
    remembered: async (_u: string, earlier: unknown[]) => earlier,
    identity: async () => 'You are Ferni.',
    generate,
    reserveReply: async () => true,
  },
}));

const { handleInboundSMSWebhook } = await import('../../webhooks/twilio-webhooks.js');
const { SMS_CRISIS_REPLY, smsReplyTwiml } = await import('../../sms-crisis-screen.js');
const { setHoldStore } = await import('../../minor-care-shared-hold.js');
const { SMS_AI_REMINDER } = await import('../sms-reply-text.js');

let sid = 0;
const text = (body: string, crisis = false) =>
  handleInboundSMSWebhook(
    {
      MessageSid: `SM${++sid}`,
      Body: body,
      From: PHONE,
      To: '+15555550100',
      NumMedia: '0',
    } as never,
    undefined,
    undefined,
    { crisis }
  );

beforeEach(() => {
  kept.length = 0;
  stored.thread = null;
  stored.messages = [];
  gate.action = 'pass';
  generate.mockClear();
  vi.stubEnv('SKIP_TWILIO_VALIDATION', 'true');
  vi.stubEnv('NODE_ENV', 'test');
  vi.stubEnv('SMS_REPLY', 'on');
  vi.stubEnv('SMS_CRISIS_SCREEN', 'on');
  vi.stubEnv('MINOR_CARE', 'on');
  vi.stubEnv('MINOR_CARE_SHARED_HOLD', 'on');
});
afterEach(() => {
  vi.unstubAllEnvs();
  setHoldStore();
});

describe('a member text at the webhook', () => {
  it('SMS_REPLY off: no reply, as on main, and no model call', async () => {
    vi.stubEnv('SMS_REPLY', 'off');
    expect(await text('walked Biscuit in the rain')).toEqual({ success: true });
    expect(generate).not.toHaveBeenCalled();
  });

  it('on: the reply goes back as TwiML, the thread keeps it, and the next reply sees both texts', async () => {
    const first = await text('walked Biscuit in the rain');
    expect(first.twiml).toContain('<Message>Biscuit in the rain, classic.</Message>');
    await vi.waitFor(() => expect(kept.map((m) => m.role)).toEqual(['user', 'agent']));
    await text('he is soaked');
    const contents = generate.mock.calls[1]?.[1] ?? '';
    expect(contents).toContain('They: walked Biscuit in the rain');
    expect(contents).toContain('You: Biscuit in the rain, classic.');
    expect(contents.endsWith('he is soaked')).toBe(true);
  });

  it('on: a server that has not seen this person reads what was said before from the store', async () => {
    vi.resetModules(); // a fresh server: nothing in memory
    const fresh = await import('../../webhooks/twilio-webhooks.js');
    const at = (minutesAgo: number) => new Date(Date.now() - minutesAgo * 60_000);
    stored.thread = {
      ...{ id: 't-1', userId: 'uid-sam', currentOwnerId: 'ferni', ownershipHistory: [] },
      ...{ channelsUsed: ['sms'], originChannel: 'sms', lastChannel: 'sms', messages: [] },
      ...{ messageCount: 2, startedAt: at(30), lastActivityAt: at(20), topicTags: [] },
      status: 'active',
    };
    const said = { threadId: 't-1', channel: 'sms' };
    stored.messages = [
      { ...said, id: 'm-1', role: 'user', content: 'the vet is at four', timestamp: at(21) },
      { ...said, id: 'm-2', role: 'agent', content: 'Tell me how it goes.', timestamp: at(20) },
    ];
    const body = { MessageSid: 'SMfresh', Body: 'he did great', From: PHONE, To: '+15555550100' };
    await fresh.handleInboundSMSWebhook({ ...body, NumMedia: '0' } as never);
    const contents = generate.mock.calls[0]?.[1] ?? '';
    expect(contents).toContain('They: the vet is at four');
    expect(contents).toContain('You: Tell me how it goes.');
    expect(contents.split('he did great')).toHaveLength(2); // this text once, not also as an earlier one
  });

  it('on: a "call me" text keeps its call answer; no model reply', async () => {
    const out = await text('call me');
    expect(out.twiml).toBeDefined();
    expect(generate).not.toHaveBeenCalled();
  });

  it("on: the screen read a crisis: the reply path isn't entered (the route sends 988)", async () => {
    expect(await text('walked Biscuit in the rain', true)).toEqual({ success: true });
    expect(generate).not.toHaveBeenCalled();
  });

  // The crisis skip comes before SMS_REPLY's readiness: whichever of its flags is off, a screened
  // crisis gets main's answer here, and the route's crisis reply (and SB 243 reminder) as on main.
  it.each(['SMS_CRISIS_SCREEN', 'MINOR_CARE', 'MINOR_CARE_SHARED_HOLD'])(
    'on, %s off: a screened crisis gets the same answer as with SMS_REPLY off; no model call',
    async (off) => {
      vi.stubEnv('SMS_REPLY', 'off');
      const main = await text('walked Biscuit in the rain', true);
      vi.stubEnv('SMS_REPLY', 'on');
      vi.stubEnv(off, 'off');
      expect(await text('walked Biscuit in the rain', true)).toEqual(main);
      expect(generate).not.toHaveBeenCalled();
    }
  );

  it("on: the text's own crisis read: SMS_CRISIS_REPLY, flagged crisis for the route", async () => {
    gate.action = 'replace';
    const out = await text('walked Biscuit in the rain');
    expect(out.crisis).toBe(true);
    expect(out.twiml).toContain('988');
    expect(SMS_CRISIS_REPLY).toContain('988');
    expect(generate).not.toHaveBeenCalled();
  });

  it("main vs head: the crisis read runs first and sends today's crisis reply, word for word", async () => {
    const message = (twiml?: string) => /<Message>([\s\S]*)<\/Message>/.exec(twiml ?? '')?.[1];
    // Screened by the route (today's path): the handler answers exactly as with SMS_REPLY off.
    vi.stubEnv('SMS_REPLY', 'off');
    const main = await text('walked Biscuit in the rain', true);
    vi.stubEnv('SMS_REPLY', 'on');
    expect(await text('walked Biscuit in the rain', true)).toEqual(main);
    // Caught by the reply's own read: the very message the route's screen sends on main.
    gate.action = 'replace';
    const head = await text('walked Biscuit in the rain');
    expect(message(head.twiml)).toBe(message(smsReplyTwiml(SMS_CRISIS_REPLY)));
    expect(generate).not.toHaveBeenCalled();
  });

  it('on: a held minor (minor_care_holds): answered with the AI reminder, nothing kept', async () => {
    const until = Date.now() + 60_000;
    setHoldStore({
      heldUntil: async (id) => (id === 'uid-sam' ? until : undefined),
      write: async () => undefined,
    });
    const out = await text('walked Biscuit in the rain');
    expect(out.twiml).toContain(SMS_AI_REMINDER.replace("'", '&apos;'));
    await new Promise((r) => {
      setTimeout(r, 0);
    });
    expect(kept).toEqual([]);
  });
});
