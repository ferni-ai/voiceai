/**
 * What a member and Ferni typed to each other lately, from the stored thread they share with
 * their calls. Nothing is stored for a held minor, so nothing is found for one.
 *
 * @module services/conversation-thread/typed-messages
 */
import { loadActiveThread, loadMessages } from './thread-persistence.js';
import type { ThreadMessage } from './types.js';

/**
 * Their texts and emails on the active thread since `since`, oldest first. Only the thread's
 * newest messages are read, so texts from before a long call since then are not found: that
 * call already knew them.
 */
export async function typedMessagesSince(userId: string, since: Date): Promise<ThreadMessage[]> {
  const thread = await loadActiveThread(userId);
  if (!thread) return [];
  return (await loadMessages(userId, thread.id)).filter(
    (m) =>
      (m.channel === 'sms' || m.channel === 'email') && m.role !== 'system' && m.timestamp >= since
  );
}
