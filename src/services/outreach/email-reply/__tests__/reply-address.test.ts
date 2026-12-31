/**
 * EMAIL_REPLY_ADDRESS: an email to the member's own verified address carries a
 * private reply address; everyone else, and every failure, keeps the usual one.
 */
import { createHash } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  EmailSendResult,
  EmailSender,
  OutgoingEmail,
} from '../../../../types/email-sender.js';

const getFirebaseUser = vi.hoisted(() => vi.fn());
const getFirestoreDb = vi.hoisted(() => vi.fn());
vi.mock('../../../identity/firebase-auth.js', () => ({ getFirebaseUser }));
vi.mock('../../../../utils/firestore-utils.js', async (orig) => ({
  ...(await orig<object>()),
  getFirestoreDb,
}));

const { addressWrittenTo } = await import('../reply-address.js');
const { setEmailSenderForTests } = await import('../../../email-transport/index.js');
const { sendViaWorkspace } = await import('../../delivery/workspace-email.js');

const PRIVATE = /^replies\+r_([0-9a-f]{32})@ferni\.example$/;
const USUAL = 'support@ferni.example';

const saved = new Map<string, Record<string, unknown>>();
const create = vi.fn(async (id: string, data: Record<string, unknown>) => {
  saved.set(id, data);
});
const send = vi.fn(async (_email: OutgoingEmail): Promise<EmailSendResult> => ({
  ok: true,
  provider: 'gmail',
  messageId: 'gm-1',
}));
const gmail: EmailSender = { provider: 'gmail', isConfigured: () => true, send };

/** Sends one email and returns the Reply-To it carried. */
async function replyToOf(overrides: { to?: string; userId?: string } = {}) {
  const result = await sendViaWorkspace(
    {
      to: 'sam.rivera@mail.example',
      subject: 'Tomorrow',
      body: 'Good luck.',
      personaId: 'ferni',
      userId: 'uid-sam',
      outreachId: 'out-1',
      ...overrides,
    },
    '<p>Good luck.</p>',
    'Good luck.',
    { personaName: 'Ferni' }
  );
  expect(result.success).toBe(true);
  return send.mock.lastCall?.[0].replyTo;
}

beforeEach(() => {
  vi.stubEnv('EMAIL_REPLY_ADDRESS', 'on');
  vi.stubEnv('EMAIL_REPLY_MAILBOX', 'replies@ferni.example');
  vi.stubEnv('EMAIL_REPLY_TO', USUAL);
  saved.clear();
  vi.clearAllMocks();
  getFirebaseUser.mockResolvedValue({ email: 'Sam.Rivera@mail.example', emailVerified: true });
  getFirestoreDb.mockReturnValue({
    collection: (name: string) => ({
      doc: (id: string) => ({
        create: async (data: Record<string, unknown>) => create(`${name}/${id}`, data),
      }),
    }),
  });
  setEmailSenderForTests(gmail);
});

afterEach(() => {
  setEmailSenderForTests(null);
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe('private reply address', () => {
  it("is on mail to the member's own verified address, and saved as theirs for 30 days", async () => {
    const token = PRIVATE.exec((await replyToOf()) ?? '')?.[1] ?? '';
    expect(token).not.toBe('');

    const id = createHash('sha256').update(token).digest('hex');
    const record = saved.get(`email_reply_tokens/${id}`);
    expect(record).toMatchObject({ userId: 'uid-sam', personaId: 'ferni', outreachId: 'out-1' });
    const { createdAt, expireAt } = record as { createdAt: string; expireAt: Date };
    expect(expireAt.getTime() - Date.parse(createdAt)).toBe(30 * 24 * 3600_000);
    // The store can't be turned back into an address, and keeps no email
    expect(JSON.stringify([...saved])).not.toContain(token);
    expect(JSON.stringify([...saved])).not.toMatch(/mail\.example/i);
  });

  it('is new for every email', async () => {
    expect(await replyToOf()).not.toBe(await replyToOf());
  });

  it("is never on mail to someone else, though it carries the member's userId", async () => {
    expect(await replyToOf({ to: 'jo.contact@mail.example' })).toBe(USUAL);
    expect(saved.size).toBe(0);
  });

  it("is not given while the member's address is unverified, or to a phone account", async () => {
    getFirebaseUser.mockResolvedValue({ email: 'sam.rivera@mail.example', emailVerified: false });
    expect(await replyToOf()).toBe(USUAL);
    getFirebaseUser.mockResolvedValue({ email: 'sam.rivera@mail.example', emailVerified: true });
    expect(await replyToOf({ userId: 'phone:+18015550100' })).toBe(USUAL);
    expect(saved.size).toBe(0);
  });

  it('changes nothing with the flag off', async () => {
    vi.stubEnv('EMAIL_REPLY_ADDRESS', 'off');
    expect(await replyToOf()).toBe(USUAL);
    expect(getFirebaseUser).not.toHaveBeenCalled();
    expect(saved.size).toBe(0);
  });

  it.each(['', 'not-an-address', 'Ferni <replies@ferni.example>', 'replies+x@ferni.example'])(
    'keeps the usual address when the mailbox is set to "%s"',
    async (mailbox) => {
      vi.stubEnv('EMAIL_REPLY_MAILBOX', mailbox);
      expect(await replyToOf()).toBe(USUAL);
    }
  );

  it('still sends, with the usual address, when the address cannot be saved', async () => {
    create.mockRejectedValueOnce(new Error('unavailable'));
    expect(await replyToOf()).toBe(USUAL);
    getFirestoreDb.mockReturnValue(null);
    expect(await replyToOf()).toBe(USUAL);
  });

  it('does not hold the email back when the store hangs', async () => {
    vi.useFakeTimers();
    create.mockReturnValueOnce(new Promise<void>(() => {}));
    const replyTo = replyToOf();
    await vi.advanceTimersByTimeAsync(3000);
    expect(await replyTo).toBe(USUAL);
  });
});

describe('the address a message came to', () => {
  it('is the same private one, and nothing without a mailbox', () => {
    expect(addressWrittenTo('a'.repeat(32))).toBe(`replies+r_${'a'.repeat(32)}@ferni.example`);
    vi.stubEnv('EMAIL_REPLY_MAILBOX', '');
    expect(addressWrittenTo('a'.repeat(32))).toBeUndefined();
  });
});
