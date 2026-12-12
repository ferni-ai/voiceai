/**
 * Webhook integration tests for SMS_QUICK_DISMISS_ACTIONS inside
 * handleInboundSMSWebhook: flag-off parity, SMS_REPLY=off operation, STOP/HELP
 * precedence, and crisis-screen precedence.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const PHONE = '+15555550177';
const UID = 'uid-quick-dismiss';

const quickDismissSpy = vi.hoisted(() => vi.fn<(...args: unknown[]) => Promise<string | null>>());
const smsMemberReplySpy = vi.hoisted(() => vi.fn(async () => null));
const routeInboundSpy = vi.hoisted(() =>
  vi.fn(async () => ({
    routeDecision: { agentId: 'ferni', confidence: 0.9 },
    shouldInitiateCall: false,
    callNow: false,
  }))
);

vi.mock('../../../identity/firebase-auth.js', async (orig) => ({
  ...(await orig<object>()),
  getFirebaseUserByPhoneOrThrow: async (e164: string) => (e164 === PHONE ? { uid: UID } : null),
}));
vi.mock('../../proactive-channels/sms-replies.js', () => ({
  handleProactiveSmsReply: async () => null,
}));
vi.mock('../../../contacts/optimal-timing.js', () => ({
  findContactByPhone: async () => null,
  markContactResponded: vi.fn(),
}));
vi.mock('../../../conversation-thread/inbound-router.js', () => ({
  handleInboundSMS: routeInboundSpy,
}));
vi.mock('../../sms-reply/sms-reply.js', () => ({
  smsMemberReply: smsMemberReplySpy,
}));
vi.mock('../../sms-task-actions.js', async (orig) => {
  const actual = await orig<typeof import('../../sms-task-actions.js')>();
  return {
    ...actual,
    handleQuickDismissSms: (...args: unknown[]) => quickDismissSpy(...args),
  };
});

const { handleInboundSMSWebhook } = await import('../twilio-webhooks.js');
const { setHoldStore } = await import('../../minor-care-shared-hold.js');
const { handleQuickDismissSms: realHandleQuickDismiss } = await vi.importActual<
  typeof import('../../sms-task-actions.js')
>('../../sms-task-actions.js');

/** Every task-store write the real quick-dismiss handler made (pending or applied). */
const taskChanges: unknown[] = [];

let sid = 0;
function sendSms(body: string, opts: { crisis?: boolean } = {}) {
  return handleInboundSMSWebhook(
    {
      MessageSid: `SMQ${++sid}`,
      Body: body,
      From: PHONE,
      To: '+15555550100',
      NumMedia: '0',
    } as never,
    undefined,
    undefined,
    opts
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  taskChanges.length = 0;
  vi.stubEnv('SKIP_TWILIO_VALIDATION', 'true');
  vi.stubEnv('NODE_ENV', 'test');
  vi.stubEnv('SMS_REPLY', 'off');
  vi.stubEnv('SMS_QUICK_DISMISS_ACTIONS', 'off');
  quickDismissSpy.mockImplementation(async (userId, fromPhone, body) =>
    realHandleQuickDismiss(String(userId), String(fromPhone), String(body), {
      env: process.env,
      now: () => new Date('2026-12-10T15:00:00.000Z'),
      store: {
        recentCheckins: async () => [
          {
            id: 'chk-wh-1',
            userId: UID,
            sessionId: 'morning-brief:2026-12-10',
            sentAt: '2026-12-10T13:00:00.000Z',
            question: 'Brief',
            status: 'sent',
            phoneLast4: '0177',
            phoneHash: 'h',
            kind: 'morning-brief',
            refId: 'morning-brief:2026-12-10',
            personaId: 'alex-chen',
            itemRefs: [{ store: 'tasks', ref: 'task-1' }],
          },
        ],
        setPendingAction: async (...args: unknown[]) => {
          taskChanges.push(args);
        },
        applyAction: async (_u, refs) => {
          taskChanges.push(refs);
          return refs.length;
        },
      },
    })
  );
});

afterEach(() => {
  vi.unstubAllEnvs();
  setHoldStore();
});

describe('twilio webhook quick-dismiss integration', () => {
  it('preserves byte-identical parity when SMS_QUICK_DISMISS_ACTIONS is off', async () => {
    const result = await sendSms('drop');
    expect(result).toEqual({ success: true });
    expect(result.twiml).toBeUndefined();
    expect(routeInboundSpy).toHaveBeenCalledTimes(1);
    expect(smsMemberReplySpy).toHaveBeenCalledTimes(1);
  });

  it('handles quick-dismiss even when SMS_REPLY is off and returns persona TwiML', async () => {
    vi.stubEnv('SMS_QUICK_DISMISS_ACTIONS', 'on');
    vi.stubEnv('SMS_REPLY', 'off');

    const result = await sendSms('drop');
    expect(result.success).toBe(true);
    expect(result.twiml).toContain('Dropped. Won&apos;t bring it up again.');
    expect(routeInboundSpy).not.toHaveBeenCalled();
    expect(smsMemberReplySpy).not.toHaveBeenCalled();
  });

  it('keeps STOP and HELP keywords ahead of quick-dismiss', async () => {
    vi.stubEnv('SMS_QUICK_DISMISS_ACTIONS', 'on');

    const stopRes = await sendSms('STOP');
    expect(stopRes.success).toBe(true);
    expect(quickDismissSpy).not.toHaveBeenCalled();

    const helpRes = await sendSms('HELP');
    expect(helpRes.success).toBe(true);
    expect(quickDismissSpy).not.toHaveBeenCalled();
  });

  it('gives crisis-screen strict precedence: crisis=true skips quick-dismiss completely', async () => {
    vi.stubEnv('SMS_QUICK_DISMISS_ACTIONS', 'on');

    const result = await sendSms('drop', { crisis: true });
    expect(result.success).toBe(true);
    expect(result.twiml).toBeUndefined();
    expect(quickDismissSpy).not.toHaveBeenCalled();
  });

  it('never acts on a task for a MINOR_CARE held sender: "done" takes the held path', async () => {
    vi.stubEnv('SMS_QUICK_DISMISS_ACTIONS', 'on');
    vi.stubEnv('MINOR_CARE', 'on');
    vi.stubEnv('MINOR_CARE_SHARED_HOLD', 'on');
    setHoldStore({
      heldUntil: async (key) => (key === UID ? Date.now() + 60_000 : undefined),
      write: async () => undefined,
    });

    const result = await sendSms('done');
    expect(result.success).toBe(true);
    expect(quickDismissSpy).not.toHaveBeenCalled();
    expect(taskChanges).toEqual([]);
    expect(routeInboundSpy).toHaveBeenCalledTimes(1);
    expect(routeInboundSpy.mock.calls[0]).toEqual([UID, PHONE, 'done', false, true]);
  });

  it('falls through to normal routing for negated replies like "not done yet"', async () => {
    vi.stubEnv('SMS_QUICK_DISMISS_ACTIONS', 'on');

    const result = await sendSms('not done yet');
    expect(result.success).toBe(true);
    expect(result.twiml).toBeUndefined();
    expect(quickDismissSpy).toHaveBeenCalledTimes(1);
    expect(routeInboundSpy).toHaveBeenCalledTimes(1);
  });
});
