/** An emailed reply is on the member's thread only once it is saved. */
import { describe, expect, it, vi } from 'vitest';

const saveMessage = vi.hoisted(() => vi.fn());
vi.mock('../thread-persistence.js', () => ({
  saveMessage,
  saveThread: vi.fn(async () => true),
  loadThread: vi.fn(async () => null),
  loadActiveThread: vi.fn(async () => null),
  loadMessages: vi.fn(async () => []),
}));
const { keepInboundEmail } = await import('../inbound-email.js');
const { getActiveThread, getMessages } = await import('../thread-manager.js');

const email = { personaId: 'maya-santos', outreachId: 'out-1', text: 'It went well!' };

describe('keepInboundEmail', () => {
  it('adds it to the thread as their email', async () => {
    saveMessage.mockResolvedValue(true);
    await keepInboundEmail({ ...email, userId: 'uid-sam' });
    const thread = await getActiveThread('uid-sam');
    expect(await getMessages(thread?.id ?? '')).toMatchObject([
      { role: 'user', channel: 'email', direction: 'inbound', content: 'It went well!' },
    ]);
  });

  it('throws when it could not be saved, so it is read again', async () => {
    saveMessage.mockResolvedValue(false);
    await expect(keepInboundEmail({ ...email, userId: 'uid-jo' })).rejects.toThrow('not saved');
  });
});
