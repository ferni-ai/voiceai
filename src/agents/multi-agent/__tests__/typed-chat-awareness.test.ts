/**
 * CALL_KNOWS_TEXT_CHAT through the call-start block: what a call is told of the texts and emails
 * the two of them wrote, and when it is told nothing. The stored thread, the crisis signals and
 * the forgotten topics are fakes. Fictional people only.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  messages: vi.fn(),
  crises: vi.fn(),
  topics: vi.fn(),
}));
vi.mock('../../../services/conversation-thread/thread-persistence.js', () => ({
  loadActiveThread: async () => ({ id: 't-1' }),
  loadMessages: h.messages,
}));
vi.mock('../../../services/human-transfer/crisis-signals.js', async (orig) => ({
  ...(await orig<object>()),
  crisisLevelSignalsSince: h.crises,
  quietHoldUntil: async () => 0,
}));
vi.mock('../../../utils/firestore-utils.js', async (orig) => ({
  ...(await orig<object>()),
  getFirestoreDb: () => ({}),
}));
vi.mock('../../../memory/index.js', async (orig) => ({
  ...(await orig<object>()),
  forgottenWithin: h.topics,
}));

const { recentTextsBlock } = await import('../recent-texts-awareness.js');
const { rememberCallerRecognition, rememberDispatchIdentity } =
  await import('../../voice-agent-entry/caller-recognition.js');
await import('../../voice-agent-entry/recent-texts-owner-register.js');

const { SMS_CRISIS_REPLY, SMS_CRISIS_CALLING_REPLY } =
  await import('../../../services/outreach/sms-crisis-screen.js');
const { SMS_AFTER_CRISIS_REPLY } =
  await import('../../../services/outreach/sms-reply/sms-reply-text.js');

const HOUR = 3_600_000;
const message = (role: string, content: string, hoursAgo: number, channel = 'sms') => ({
  ...{ id: content, threadId: 't-1', role, channel, content },
  timestamp: new Date(Date.now() - hoursAgo * HOUR),
});
const CHAT = [
  message('user', 'the vet is at four, I am nervous', 3),
  message('agent', 'Biscuit is tough. Tell me how it goes.', 2),
];
const block = async (id: string, env: Record<string, string> = { CALL_KNOWS_TEXT_CHAT: 'on' }) =>
  recentTextsBlock(id, 'uid-sam', 'UTC', false, { env });

let n = 0;
let session = '';
beforeEach(async () => {
  await import('../../../services/outreach/recent-chat.js'); // the first load may outlast the bound
  session = `tc-${++n}`;
  rememberDispatchIdentity(session, 'web_auth', '{}');
  h.messages.mockReset().mockResolvedValue(CHAT);
  h.crises.mockReset().mockResolvedValue([]);
  h.topics.mockReset().mockResolvedValue(() => false);
});
afterEach(() => vi.useRealTimers());

describe('what was said by text, at call start', () => {
  it('both sides, in order, with how long ago', async () => {
    const said = await block(session);
    expect(said).toContain(
      'They wrote: "the vet is at four, I am nervous"\nYou wrote: "Biscuit is tough. Tell me how it goes."'
    );
    expect(said).toContain('about 2 hours ago');
  });

  it('flag off: nothing read, nothing told', async () => {
    expect(await block(session, {})).toBe('');
    expect(h.messages).not.toHaveBeenCalled();
  });

  it('emails count; what was said on a call and anything over a day old do not', async () => {
    h.messages.mockResolvedValue([
      message('user', 'an old text', 25),
      message('user', 'said on a call', 2, 'voice'),
      message('user', 'from an email', 1, 'email'),
    ]);
    const said = await block(session);
    expect(said).toContain('from an email');
    expect(said).not.toMatch(/an old text|said on a call/);
  });

  it('a caller not proven to be the owner: nothing read', async () => {
    rememberCallerRecognition('tc-phone', { status: 'maybe', attestation: 'none' });
    const env = { CALL_KNOWS_TEXT_CHAT: 'on' };
    expect(await recentTextsBlock('tc-phone', 'uid-sam', 'UTC', true, { env })).toBe('');
    expect(h.messages).not.toHaveBeenCalled();
  });

  it('a message about a forgotten topic is left out', async () => {
    h.topics.mockResolvedValue((text: string) => text.includes('vet'));
    const said = await block(session);
    expect(said).toContain('Biscuit is tough');
    expect(said).not.toContain('vet');
  });
});

describe('nothing is told', () => {
  it('in the days after a crisis', async () => {
    h.crises.mockResolvedValue([{ timestamp: new Date().toISOString() }]);
    expect(await block(session)).toBe('');
  });

  it('when one of the messages reads as a crisis, even with no crisis on record', async () => {
    h.messages.mockResolvedValue([...CHAT, message('user', 'I want to kill myself', 1)]);
    expect(await block(session)).toBe('');
  });

  // A veiled text the classifier caught: its words score clean, and the crisis record was not stored.
  const VEILED = 'I gave Biscuit to my sister, she will need a home';

  it('when the crisis screen marked a text whose words read clean', async () => {
    h.messages.mockResolvedValue([...CHAT, message('user', VEILED, 1)]);
    expect(await block(session)).toContain('Biscuit to my sister');
    const marked = { ...message('user', VEILED, 1), metadata: { crisisAnswered: true } };
    h.messages.mockResolvedValue([...CHAT, marked]);
    expect(await block(session)).toBe('');
  });

  it.each([SMS_CRISIS_REPLY, SMS_CRISIS_CALLING_REPLY, SMS_AFTER_CRISIS_REPLY])(
    'when Ferni answered a text whose words read clean with: %s',
    async (reply) => {
      h.messages.mockResolvedValue([message('user', VEILED, 1), message('agent', reply, 1)]);
      expect(await block(session)).toBe('');
    }
  );

  it.each([
    ['the crisis signals', h.crises],
    ['the thread', h.messages],
  ])('when %s cannot be read', async (_what, read) => {
    read.mockRejectedValue(new Error('down'));
    expect(await block(session)).toBe('');
  });

  it('when the forgotten topics cannot be read in time', async () => {
    h.topics.mockResolvedValue(null);
    expect(await block(session)).toBe('');
  });

  it('when a read is slow: the call goes on within the bound', async () => {
    h.messages.mockReturnValue(
      new Promise(() => {
        /* never settles */
      })
    );
    const started = Date.now();
    expect(await block(session)).toBe('');
    expect(Date.now() - started).toBeLessThan(1_000);
  });
});
