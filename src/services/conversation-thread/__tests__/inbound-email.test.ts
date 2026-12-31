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
const { emailThreadOf } = await import('../inbound-email.js');
const { getActiveThread, getMessages } = await import('../thread-manager.js');

const email = { personaId: 'maya-santos', outreachId: 'out-1' };

describe('emailThreadOf', () => {
  it('keeps both sides as emails, and the next one sees them', async () => {
    saveMessage.mockResolvedValue(true);
    const thread = await emailThreadOf({ ...email, userId: 'uid-sam' });
    expect(thread).toMatchObject({ earlier: [], answersToday: 0 });
    await thread.keepTheirs('It went well!');
    await thread.keepAnswer('So glad.');
    const active = await getActiveThread('uid-sam');
    expect(await getMessages(active?.id ?? '')).toMatchObject([
      { role: 'user', channel: 'email', direction: 'inbound', content: 'It went well!' },
      { role: 'agent', agentId: 'maya-santos', channel: 'email', direction: 'outbound' },
    ]);
    expect(await emailThreadOf({ ...email, userId: 'uid-sam' })).toMatchObject({
      earlier: [
        { from: 'person', text: 'It went well!' },
        { from: 'agent', text: 'So glad.' },
      ],
      answersToday: 1,
    });
  });

  it('throws when it could not be saved, so it is read again', async () => {
    saveMessage.mockResolvedValue(false);
    const thread = await emailThreadOf({ ...email, userId: 'uid-jo' });
    await expect(thread.keepTheirs('hi')).rejects.toThrow('not saved');
  });
});
