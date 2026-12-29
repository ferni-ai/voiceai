/** A thread's latest messages: stored and in-memory joined once each, and memory alone when slow. */
import { afterEach, describe, expect, it, vi } from 'vitest';

const loadMessages = vi.hoisted(() => vi.fn());
vi.mock('../thread-persistence.js', () => ({
  saveMessage: vi.fn(async () => true),
  saveThread: vi.fn(async () => true),
  loadThread: vi.fn(async () => null),
  loadActiveThread: vi.fn(async () => null),
  loadMessages,
}));
const { latestMessages } = await import('../latest-messages.js');
const { addMessage, getOrCreateThread } = await import('../thread-manager.js');

const at = (minutesAgo: number) => new Date(Date.now() - minutesAgo * 60_000);
const user = { role: 'user', channel: 'sms', direction: 'inbound' } as const;

async function threadWith(userId: string) {
  const thread = await getOrCreateThread(userId, 'sms', 'ferni');
  const mine = await addMessage(thread.id, { ...user, content: 'here', timestamp: at(1) });
  return { thread, mine };
}

afterEach(() => vi.useRealTimers());

describe('latestMessages', () => {
  it('joins what another server stored with what this one holds, in order, once each', async () => {
    const { thread, mine } = await threadWith('uid-sam');
    const other = { ...mine, id: 'm-other', content: 'on a call', channel: 'voice' as const };
    loadMessages.mockResolvedValue([{ ...other, timestamp: at(5) }, mine]);
    const got = await latestMessages(thread, 6);
    expect(got.map((m) => m.content)).toEqual(['on a call', 'here']);
    expect((await latestMessages(thread, 1)).map((m) => m.content)).toEqual(['here']);
  });

  it('a slow store: what is in memory, after a second', async () => {
    const { thread } = await threadWith('uid-jo');
    vi.useFakeTimers();
    loadMessages.mockReturnValue(
      new Promise(() => {
        /* never settles */
      })
    );
    const got = latestMessages(thread, 6);
    await vi.advanceTimersByTimeAsync(1_000);
    expect((await got).map((m) => m.content)).toEqual(['here']);
  });
});
