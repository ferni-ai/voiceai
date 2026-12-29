/**
 * EMAIL_INBOUND: a reply is kept once, on the thread of the member it is proven
 * to come from, and on nobody's otherwise. EMAIL_REPLY: it is answered once, in
 * the same email thread. Fictional people and domains only.
 */
import { createHash } from 'node:crypto';
import type { ServerResponse } from 'http';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MailMessage } from '../gmail-message.js';
import type { ReplyMailbox } from '../reply-mailbox.js';
import { SMS_CRISIS_REPLY } from '../../sms-crisis-screen.js';
import { SMS_AI_REMINDER } from '../../sms-reply/sms-reply-text.js';

type Doc = Record<string, unknown>;
const docs = vi.hoisted(() => new Map<string, Record<string, unknown>>());
const getFirebaseUserOrThrow = vi.hoisted(() => vi.fn());
const sharedHeldStrict = vi.hoisted(() => vi.fn());
const emailThreadOf = vi.hoisted(() => vi.fn());
const answerReply = vi.hoisted(() => vi.fn());
const screenReply = vi.hoisted(() => vi.fn());
const quietAfterCrisis = vi.hoisted(() => vi.fn());
const recordQuietHold = vi.hoisted(() => vi.fn());
const writeOutreachConsent = vi.hoisted(() => vi.fn());
const sendGatedAppEmail = vi.hoisted(() => vi.fn());
/** The mail transport: only the crisis reply goes straight to it. */
const send = vi.hoisted(() => vi.fn());
const logError = vi.hoisted(() => vi.fn());
const keepTheirs = vi.fn();
const keepAnswer = vi.fn();

vi.mock('../../../identity/firebase-auth.js', () => ({
  getFirebaseUserOrThrow,
  getFirebaseUser: vi.fn(),
}));
vi.mock('../../../../utils/safe-logger.js', async (orig) => {
  const actual = await orig<typeof import('../../../../utils/safe-logger.js')>();
  const createLogger: typeof actual.createLogger = (...args) =>
    Object.assign(Object.create(actual.createLogger(...args)), { error: logError });
  return { ...actual, createLogger };
});
vi.mock('../../minor-care-shared-hold.js', () => ({ sharedHeldStrict, recordQuietHold }));
vi.mock('../../../../agents/safety/crisis-quiet-window.js', () => ({ quietAfterCrisis }));
vi.mock('../../outreach-consent.js', () => ({
  readOutreachConsent: async () => ({ channels: ['sms', 'email'] }),
  writeOutreachConsent,
}));
vi.mock('../../../conversation-thread/index.js', () => ({ emailThreadOf }));
vi.mock('../answer-reply.js', () => ({ answerReply, screenReply }));
vi.mock('../../delivery/index.js', () => ({ sendGatedAppEmail }));
vi.mock('../../../email-transport/index.js', () => ({ getEmailSender: () => ({ send }) }));
vi.mock('../reply-address.js', () => ({
  privateReplyAddress: async (to: string) => `private-for-${to}`,
  addressWrittenTo: (token: string) => `same-${token}`,
}));
vi.mock('../../../../utils/firestore-utils.js', async (orig) => {
  const ref = (key: string) => ({
    get: async () => ({ data: () => docs.get(key) }),
    set: (data: Doc) => void docs.set(key, data),
    update: async (data: Doc) => void docs.set(key, { ...docs.get(key), ...data }),
    firestore: {
      runTransaction: async (run: (tx: object) => Promise<unknown>) =>
        run({
          get: async (r: { get: () => unknown }) => r.get(),
          set: (r: { set: (d: Doc) => void }, data: Doc) => {
            r.set(data);
          },
        }),
    },
  });
  const db = { collection: (name: string) => ({ doc: (id: string) => ref(`${name}/${id}`) }) };
  return { ...(await orig<object>()), getFirestoreDb: () => db };
});

const { collectReplies } = await import('../collect-replies.js');
const { handleEmailRepliesJob } =
  await import('../../../../api/scheduled-jobs/email-replies-job.js');

const TOKEN = 'a'.repeat(32);
const NOW = new Date('2026-12-28T12:00:00.000Z');
const later = (minutes: number): Date => new Date(NOW.getTime() + minutes * 60_000);

function mail(from = 'sam@mail.example', body = 'It went well!'): MailMessage {
  const headers = {
    'Delivered-To': `replies+r_${TOKEN}@ferni.example`,
    'Authentication-Results': `mx.google.com; dmarc=pass header.from=${from.split('@')[1]}`,
    From: from,
    Subject: 'Tomorrow',
    'Message-ID': '<m2@mail.example>',
    References: '<m1@ferni.example>',
  };
  return {
    id: 'g1',
    threadId: 't1',
    payload: {
      mimeType: 'text/plain',
      headers: Object.entries(headers).map(([name, value]) => ({ name, value })),
      body: { data: Buffer.from(body).toString('base64url') },
    },
  };
}
const box = (message: MailMessage = mail()) =>
  ({
    recentIds: vi.fn(async () => ['g1']),
    message: vi.fn(async () => message),
  }) satisfies ReplyMailbox;

beforeEach(() => {
  vi.resetAllMocks();
  docs.clear();
  docs.set(`email_reply_tokens/${createHash('sha256').update(TOKEN).digest('hex')}`, {
    ...{ userId: 'uid-sam', personaId: 'maya-santos', outreachId: 'out-1' },
    createdAt: '2026-12-20T12:00:00.000Z',
  });
  getFirebaseUserOrThrow.mockResolvedValue({ email: 'Sam@mail.example', emailVerified: true });
  sharedHeldStrict.mockResolvedValue(false);
  emailThreadOf.mockResolvedValue({ earlier: [], answersToday: 2, keepTheirs, keepAnswer });
  keepTheirs.mockResolvedValue(undefined);
  keepAnswer.mockResolvedValue(undefined);
  screenReply.mockResolvedValue({ crisis: false });
  answerReply.mockResolvedValue({ text: 'So glad.' });
  sendGatedAppEmail.mockResolvedValue({ ok: true });
  send.mockResolvedValue({ ok: true });
});
afterEach(() => vi.unstubAllEnvs());

describe('collectReplies', () => {
  it("keeps the member's reply, for the persona and email it answers, once", async () => {
    const mailbox = box();
    expect(await collectReplies(mailbox, NOW)).toEqual({ kept: 1 });
    const owner = { userId: 'uid-sam', personaId: 'maya-santos', outreachId: 'out-1' };
    expect(emailThreadOf).toHaveBeenCalledWith(owner);
    expect(keepTheirs).toHaveBeenCalledWith('It went well!');
    expect(await collectReplies(mailbox, later(60))).toEqual({});
    expect(keepTheirs).toHaveBeenCalledTimes(1);
  });

  it('keeps nothing from anyone else who has the address', async () => {
    expect(await collectReplies(box(mail('jo@mail.example')), NOW)).toEqual({ not_the_member: 1 });
    expect(keepTheirs).not.toHaveBeenCalled();
  });

  it("keeps nothing once the member's address is no longer verified", async () => {
    getFirebaseUserOrThrow.mockResolvedValue({ email: 'sam@mail.example', emailVerified: false });
    expect(await collectReplies(box(), NOW)).toEqual({ not_the_member: 1 });
  });

  it('keeps nothing for an address past its 30 days, or one we never gave out', async () => {
    expect(await collectReplies(box(), new Date('2027-01-19T12:00:00.000Z'))).toEqual({
      unknown_address: 1,
    });
    docs.clear();
    expect(await collectReplies(box(), NOW)).toEqual({ unknown_address: 1 });
    expect(keepTheirs).not.toHaveBeenCalled();
  });

  it('keeps nothing for a caller held under 18', async () => {
    sharedHeldStrict.mockResolvedValue(true);
    expect(await collectReplies(box(), NOW)).toEqual({ held: 1 });
    expect(keepTheirs).not.toHaveBeenCalled();
  });

  it('tries a reply again after a failure, but not while the claim holds, and gives up at three', async () => {
    getFirebaseUserOrThrow.mockRejectedValue(new Error('unavailable'));
    const mailbox = box();
    expect(await collectReplies(mailbox, NOW)).toEqual({ failed: 1 });
    expect(await collectReplies(mailbox, later(9))).toEqual({});
    expect(await collectReplies(mailbox, later(10))).toEqual({ failed: 1 });
    expect(await collectReplies(mailbox, later(20))).toEqual({ failed: 1 });
    expect(await collectReplies(mailbox, later(30))).toEqual({});
  });

  it('goes on to the next message when one fails', async () => {
    const mailbox = box();
    mailbox.recentIds.mockResolvedValue(['bad', 'g1']);
    mailbox.message.mockRejectedValueOnce(new Error('reply mailbox read failed: 500'));
    expect(await collectReplies(mailbox, NOW)).toEqual({ failed: 1, kept: 1 });
  });
});

describe('a reply that reads as a crisis', () => {
  beforeEach(() => screenReply.mockResolvedValue({ crisis: true }));

  it.each(['off', 'on'])('gets the crisis reply with EMAIL_REPLY %s', async (flag) => {
    vi.stubEnv('EMAIL_REPLY', flag);
    expect(await collectReplies(box(), NOW)).toEqual({ crisis_answered: 1 });
    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({ to: 'sam@mail.example', text: SMS_CRISIS_REPLY })
    );
    expect(answerReply).not.toHaveBeenCalled();
    expect(keepTheirs).toHaveBeenCalledWith('It went well!');
    expect(keepAnswer).toHaveBeenCalledWith(SMS_CRISIS_REPLY);
  });

  it('goes quiet on every channel, by the record of a crisis on a call', async () => {
    await collectReplies(box(), NOW);
    expect(quietAfterCrisis).toHaveBeenCalledWith(
      { userData: { userId: 'uid-sam' } },
      { action: 'replace' }
    );
    expect(recordQuietHold).not.toHaveBeenCalled();
    expect(writeOutreachConsent).not.toHaveBeenCalled();
  });

  it('also turns emails off when they asked, and never quotes them or their subject', async () => {
    writeOutreachConsent.mockRejectedValueOnce(new Error('down'));
    const words = 'I want to die.\nUnsubscribe';
    expect(await collectReplies(box(mail(undefined, words)), NOW)).toEqual({ crisis_answered: 1 });
    expect(writeOutreachConsent).toHaveBeenCalledWith('uid-sam', { channels: ['sms'] });
    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({ subject: 'Re: Your email', text: SMS_CRISIS_REPLY })
    );
  });

  it.each([
    ['on', 1],
    ['off', 0],
  ])('keeps only a quiet time for a held caller (%s)', async (mode, times) => {
    vi.stubEnv('CRISIS_QUIET_FROM_GATE', mode);
    sharedHeldStrict.mockResolvedValue(true);
    await collectReplies(box(), NOW);
    expect(recordQuietHold).toHaveBeenCalledTimes(times);
    expect(quietAfterCrisis).not.toHaveBeenCalled();
  });

  it('gets it for a held caller too, and nothing is kept', async () => {
    sharedHeldStrict.mockResolvedValue(true);
    expect(await collectReplies(box(), NOW)).toEqual({ crisis_answered: 1 });
    expect(screenReply).toHaveBeenCalledWith(expect.objectContaining({ held: true }));
    expect(emailThreadOf).not.toHaveBeenCalled();
  });

  it.each([false, true])('is not held back by "stop" (held: %s)', async (held) => {
    sharedHeldStrict.mockResolvedValue(held);
    const text = held ? `${SMS_CRISIS_REPLY}\n\n${SMS_AI_REMINDER}` : SMS_CRISIS_REPLY;
    const words = 'I want to die.\nStop emailing me.';
    expect(await collectReplies(box(mail(undefined, words)), NOW)).toEqual({ crisis_answered: 1 });
    expect(screenReply).toHaveBeenCalledWith(expect.objectContaining({ held }));
    expect(send).toHaveBeenCalledWith(expect.objectContaining({ text }));
    expect(writeOutreachConsent).toHaveBeenCalledWith('uid-sam', { channels: ['sms'] });
    expect(keepTheirs).toHaveBeenCalledTimes(held ? 0 : 1);
  });

  it('never goes through the action gate, which refuses sends in a crisis', async () => {
    sendGatedAppEmail.mockResolvedValue({ ok: false });
    expect(await collectReplies(box(), NOW)).toEqual({ crisis_answered: 1 });
    expect(sendGatedAppEmail).not.toHaveBeenCalled();
  });

  it('gets it once, even when nothing can be saved', async () => {
    keepTheirs.mockRejectedValue(new Error('not saved'));
    expect(await collectReplies(box(), NOW)).toEqual({ crisis_answered: 1 });
    expect(await collectReplies(box(), later(20))).toEqual({});
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('is tried again when the crisis reply did not go out', async () => {
    send.mockResolvedValueOnce({ ok: false });
    expect(await collectReplies(box(), NOW)).toEqual({ failed: 1 });
    expect(await collectReplies(box(), later(20))).toEqual({ crisis_answered: 1 });
  });

  it.each([
    ['someone else', 'jo@mail.example', NOW],
    ['an address past its 30 days', 'sam@mail.example', new Date('2027-01-19T12:00:00.000Z')],
  ])('from %s gets the crisis reply alone, and nothing is kept', async (_who, from, now) => {
    expect(await collectReplies(box(mail(from)), now)).toEqual({ crisis_answered_other: 1 });
    expect(screenReply).toHaveBeenCalledWith({ text: 'It went well!', earlier: [] });
    expect(send).toHaveBeenCalledWith({
      to: from,
      subject: 'Re: Your email',
      text: SMS_CRISIS_REPLY,
      replyTo: `same-${TOKEN}`,
      answers: { messageId: '<m2@mail.example>', references: '<m1@ferni.example>' },
      kind: 'transactional',
    });
    for (const kept of [emailThreadOf, quietAfterCrisis, recordQuietHold, writeOutreachConsent]) {
      expect(kept).not.toHaveBeenCalled();
    }
  });

  it.each([
    ['refused', () => send.mockResolvedValue({ ok: false, error: 'sam@mail.example refused' })],
    ['broken', () => send.mockRejectedValue(new Error('sam@mail.example refused'))],
  ])('that did not go out (%s) is an error to alert on, with no address', async (_how, fail) => {
    fail();
    expect(await collectReplies(box(), NOW)).toEqual({ failed: 1 });
    const [fields] = logError.mock.calls[0];
    expect(fields).toEqual({ event: 'EMAIL_CRISIS_REPLY_NOT_SENT', reason: 'Error' });
  });
});

describe('a reply that asks for no more emails', () => {
  it.each(['off', 'on'])('turns them off and gets no answer with EMAIL_REPLY %s', async (flag) => {
    vi.stubEnv('EMAIL_REPLY', flag);
    const asked = box(mail(undefined, 'I want to unsubscribe'));
    expect(await collectReplies(asked, NOW)).toEqual({ opted_out: 1 });
    expect(writeOutreachConsent).toHaveBeenCalledWith('uid-sam', { channels: ['sms'] });
    expect(keepTheirs).toHaveBeenCalledWith('I want to unsubscribe');
    expect(answerReply).not.toHaveBeenCalled();
  });

  it('is tried again when that could not be saved', async () => {
    writeOutreachConsent.mockRejectedValueOnce(new Error('down'));
    const asked = box(mail(undefined, 'unsubscribe'));
    expect(await collectReplies(asked, NOW)).toEqual({ failed: 1 });
    expect(await collectReplies(asked, later(20))).toEqual({ opted_out: 1 });
  });
});

describe('EMAIL_REPLY', () => {
  const answerWithFlag = async (): Promise<unknown> => {
    vi.stubEnv('EMAIL_REPLY', 'on');
    return collectReplies(box(), NOW);
  };

  it('off: nobody answers', async () => {
    await collectReplies(box(), NOW);
    expect(answerReply).not.toHaveBeenCalled();
    expect(sendGatedAppEmail).not.toHaveBeenCalled();
  });

  it('hands the guidance of the crisis read to the answer', async () => {
    screenReply.mockResolvedValue({ crisis: false, guidanceNote: '(Ask gently.)' });
    await answerWithFlag();
    expect(answerReply).toHaveBeenCalledWith(
      expect.objectContaining({ guidanceNote: '(Ask gently.)' })
    );
  });

  it('answers as the persona they wrote to, in the same thread, and keeps both sides', async () => {
    expect(await answerWithFlag()).toEqual({ answered: 1 });
    expect(answerReply).toHaveBeenCalledWith(
      expect.objectContaining({ personaId: 'maya-santos', held: false, answersToday: 2 })
    );
    expect(sendGatedAppEmail).toHaveBeenCalledWith({
      to: 'sam@mail.example',
      subject: 'Re: Tomorrow',
      text: 'So glad.',
      fromName: expect.stringMatching(/^Maya.* from Ferni$/),
      replyTo: 'private-for-sam@mail.example',
      answers: { messageId: '<m2@mail.example>', references: '<m1@ferni.example>' },
      kind: 'transactional',
      metadata: { userId: 'uid-sam', personaId: 'maya-santos', outreachId: 'out-1' },
    });
    expect(keepTheirs).toHaveBeenCalledWith('It went well!');
    expect(keepAnswer).toHaveBeenCalledWith('So glad.');
  });

  it('sends nothing when the answer is silence, and still keeps what they wrote', async () => {
    answerReply.mockResolvedValue({ silent: 'too_many' });
    expect(await answerWithFlag()).toEqual({ too_many: 1 });
    expect(sendGatedAppEmail).not.toHaveBeenCalled();
    expect(keepTheirs).toHaveBeenCalledTimes(1);
  });

  it('answers a held caller and keeps nothing', async () => {
    sharedHeldStrict.mockResolvedValue(true);
    expect(await answerWithFlag()).toEqual({ answered: 1 });
    expect(answerReply).toHaveBeenCalledWith(expect.objectContaining({ held: true, earlier: [] }));
    expect(emailThreadOf).not.toHaveBeenCalled();
  });

  it('does not answer before what they wrote is saved', async () => {
    keepTheirs.mockRejectedValue(new Error('not saved'));
    expect(await answerWithFlag()).toEqual({ failed: 1 });
    expect(sendGatedAppEmail).not.toHaveBeenCalled();
  });

  it('does not repeat an answer that did not go out', async () => {
    sendGatedAppEmail.mockResolvedValue({ ok: false });
    expect(await answerWithFlag()).toEqual({ not_sent: 1 });
    expect(keepAnswer).not.toHaveBeenCalled();
    expect(await collectReplies(box(), later(20))).toEqual({});
  });
});

describe('the job', () => {
  const answer = async (): Promise<unknown> => {
    let body = '';
    const res = { writeHead: vi.fn(), setHeader: vi.fn(), end: (text: string) => (body = text) };
    await handleEmailRepliesJob(res as unknown as ServerResponse);
    return JSON.parse(body);
  };

  it('reads nothing with EMAIL_INBOUND off', async () => {
    expect(await answer()).toMatchObject({ success: true, skipped: 'flag-off' });
  });

  it('fails without saying why in the answer when the mailbox is not signed in', async () => {
    vi.stubEnv('EMAIL_INBOUND', 'on');
    vi.stubEnv('EMAIL_REPLY_MAILBOX_CREDENTIALS', 'secret-but-broken');
    expect(await answer()).toEqual({ success: false, job: 'email-replies' });
  });
});
