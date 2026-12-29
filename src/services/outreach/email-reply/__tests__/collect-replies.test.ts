/**
 * EMAIL_INBOUND: a reply is kept once, on the thread of the member it is proven
 * to come from, and on nobody's otherwise. Fictional people and domains only.
 */
import { createHash } from 'node:crypto';
import type { ServerResponse } from 'http';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MailMessage } from '../gmail-message.js';
import type { ReplyMailbox } from '../reply-mailbox.js';

type Doc = Record<string, unknown>;
const docs = vi.hoisted(() => new Map<string, Record<string, unknown>>());
const getFirebaseUserOrThrow = vi.hoisted(() => vi.fn());
const sharedHeldStrict = vi.hoisted(() => vi.fn());
const keepInboundEmail = vi.hoisted(() => vi.fn());

vi.mock('../../../identity/firebase-auth.js', () => ({
  getFirebaseUserOrThrow,
  getFirebaseUser: vi.fn(),
}));
vi.mock('../../minor-care-shared-hold.js', () => ({ sharedHeldStrict }));
vi.mock('../../../conversation-thread/index.js', () => ({ keepInboundEmail }));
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
});
afterEach(() => vi.unstubAllEnvs());

describe('collectReplies', () => {
  it("keeps the member's reply, for the persona and email it answers, once", async () => {
    const mailbox = box();
    expect(await collectReplies(mailbox, NOW)).toEqual({ kept: 1 });
    expect(keepInboundEmail).toHaveBeenCalledWith({
      ...{ userId: 'uid-sam', personaId: 'maya-santos', outreachId: 'out-1' },
      text: 'It went well!',
    });
    expect(await collectReplies(mailbox, later(60))).toEqual({});
    expect(keepInboundEmail).toHaveBeenCalledTimes(1);
  });

  it('keeps nothing from anyone else who has the address', async () => {
    expect(await collectReplies(box(mail('jo@mail.example')), NOW)).toEqual({ not_the_member: 1 });
    expect(keepInboundEmail).not.toHaveBeenCalled();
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
    expect(keepInboundEmail).not.toHaveBeenCalled();
  });

  it('keeps nothing for a caller held under 18', async () => {
    sharedHeldStrict.mockResolvedValue(true);
    expect(await collectReplies(box(), NOW)).toEqual({ held: 1 });
    expect(keepInboundEmail).not.toHaveBeenCalled();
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
