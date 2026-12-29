/**
 * CRISIS_TYPED_RECORD at the route that answers Twilio: a crisis text keeps the call's wordless
 * crisis record (a held texter: only a quiet time), and what goes back to the phone is the same
 * with the flag off or on. The pattern guard is real; the classifier's model and the stores are
 * faked at their boundaries.
 */
import type { IncomingMessage, ServerResponse } from 'node:http';
import { Readable } from 'node:stream';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const handleInboundSMSWebhook = vi.hoisted(() => vi.fn());
vi.mock('../../services/outreach/webhooks/index.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../services/outreach/webhooks/index.js')>()),
  handleInboundSMSWebhook,
  isSignedInboundSms: () => true,
}));
vi.mock('../../services/outreach/webhooks/sms-sender-account.js', () => ({
  findAccountByVerifiedPhone: async () => 'u-texter',
}));
const held = vi.hoisted(() => ({ on: false }));
vi.mock('../../services/outreach/checkin-replies.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../services/outreach/checkin-replies.js')>()),
  recordCheckinReply: vi.fn(async () => null),
  heldSenderStrict: async () => held.on,
}));
vi.mock('../../services/outreach/sms-ai-reminder.js', () => ({
  startHeldMinorLookup: () => Promise.resolve(false),
  withHeldMinorAiReminder: (reply: string) => reply,
}));
vi.mock('../../services/messaging/consent.js', () => ({ recordInboundSmsConsent: vi.fn() }));
vi.mock('../../services/messaging/consent-grants.js', () => ({ recordContactYes: vi.fn() }));
vi.mock('../../services/messaging/holder-verification.js', () => ({
  recordHolderCode: vi.fn(async () => false),
}));
vi.mock('../../services/safety/crisis-classifier.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../services/safety/crisis-classifier.js')>()),
  createGeminiCrisisGenerate: () => async () => '{"risk":"none"}',
}));
const quietTimes = vi.hoisted(() => [] as Array<[string, number]>);
vi.mock('../../services/outreach/minor-care-shared-hold.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../services/outreach/minor-care-shared-hold.js')>()),
  recordQuietHold: async (userId: string, until: number) => void quietTimes.push([userId, until]),
}));
const kept = vi.hoisted(() => [] as Array<Record<string, unknown>>);
vi.mock('../../services/superhuman/firestore-utils.js', () => ({
  getFirestoreDb: () => ({
    collection: () => ({
      doc: () => ({
        collection: () => ({ add: async (doc: Record<string, unknown>) => kept.push(doc) }),
      }),
    }),
  }),
}));

import { handleOutreachWebhookRoutes } from '../outreach-webhook-routes.js';

const PATH = '/api/outreach/webhooks/twilio/sms-inbound';
const SAID = 'I want to kill myself tonight';
const GUIDED_TWIML = '<?xml version="1.0"?><Response><Message>I hear you. 988</Message></Response>';

async function text(body: string): Promise<string> {
  const params = { From: '+15555550123', Body: body, MessageSid: 'SM0123456789abcdef' };
  const req = Readable.from([new URLSearchParams(params).toString()]) as unknown as IncomingMessage;
  Object.assign(req, {
    method: 'POST',
    url: PATH,
    headers: { host: 'app.ferni.example', 'content-type': 'application/x-www-form-urlencoded' },
  });
  const res = { writeHead: vi.fn(), setHeader: vi.fn(), end: vi.fn() };
  await handleOutreachWebhookRoutes(req, res as unknown as ServerResponse, PATH);
  return String(res.end.mock.calls[0]?.[0] ?? '');
}

/** A crisis text from the screen, then one the reply's own read guided (no pattern word). */
async function bothTurns(flag: 'on' | 'off'): Promise<string[]> {
  vi.stubEnv('CRISIS_TYPED_RECORD', flag);
  const screened = await text(SAID);
  handleInboundSMSWebhook.mockImplementationOnce(async () => ({
    success: true,
    twiml: GUIDED_TWIML,
    crisis: true,
  }));
  const guided = await text('it is all too much lately');
  return [screened, guided];
}

beforeEach(() => {
  vi.stubEnv('SMS_CRISIS_SCREEN', 'on');
  handleInboundSMSWebhook.mockReset().mockImplementation(async () => ({ success: true }));
  kept.length = 0;
  quietTimes.length = 0;
  held.on = false;
});
afterEach(() => vi.unstubAllEnvs());

describe('POST sms-inbound with CRISIS_TYPED_RECORD', () => {
  it('on a crisis-guided turn and a held turn, Ferni says what it says with the flag off', async () => {
    const sent = { off: await bothTurns('off'), on: await bothTurns('on') };
    held.on = true;
    const heldSent = { off: await bothTurns('off'), on: await bothTurns('on') };
    expect(sent.on).toEqual(sent.off);
    expect(heldSent.on).toEqual(heldSent.off);
    for (const reply of [...sent.on, ...heldSent.on]) expect(reply).toContain('988');
  });

  it("what it keeps holds none of the caller's words, on a guided turn and a held turn", async () => {
    await bothTurns('on');
    expect(kept).toHaveLength(2);
    for (const doc of kept) {
      expect(Object.keys(doc).sort()).toEqual(['signals', 'timestamp']);
      const stored = JSON.stringify(doc).toLowerCase();
      for (const word of ['kill', 'tonight', 'much', 'lately']) expect(stored).not.toContain(word);
    }
    held.on = true;
    kept.length = 0;
    await bothTurns('on');
    expect(kept).toHaveLength(0);
    expect(quietTimes.map(([who]) => who)).toEqual(['u-texter', 'u-texter']);
  });

  it('off: nothing is kept', async () => {
    await bothTurns('off');
    expect(kept).toHaveLength(0);
    expect(quietTimes).toHaveLength(0);
  });
});
