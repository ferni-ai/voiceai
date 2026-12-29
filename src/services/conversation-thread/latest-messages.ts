/**
 * A thread's latest messages: what the store holds, joined with what this process holds.
 *
 * Each process keeps the threads it has touched in memory (thread-manager.ts), so a text that
 * lands on a freshly started server, or on one that didn't take the last text or call, had no
 * earlier messages to go on. The store has them all, but this process's own newest may still be
 * on their way there, so both are read. A slow or failed read leaves what is in memory.
 *
 * @module services/conversation-thread/latest-messages
 */
import { createLogger } from '../../utils/safe-logger.js';
import { getMessages } from './thread-manager.js';
import { loadMessages } from './thread-persistence.js';
import type { ConversationThread, ThreadMessage } from './types.js';

const log = createLogger({ module: 'latest-messages' });

/** A text's crisis read waits on this, inside Twilio's 15 s. */
const READ_WITHIN_MS = 1_000;

export async function latestMessages(
  thread: Pick<ConversationThread, 'id' | 'userId'>,
  limit: number
): Promise<ThreadMessage[]> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<'late'>((resolve) => {
    timer = setTimeout(() => resolve('late'), READ_WITHIN_MS);
  });
  const stored = await Promise.race([loadMessages(thread.userId, thread.id, limit), late]);
  clearTimeout(timer);
  if (stored === 'late')
    log.warn({ threadId: thread.id }, 'Stored messages too slow; using memory');
  const byId = new Map<string, ThreadMessage>();
  for (const m of stored === 'late' ? [] : stored) byId.set(m.id, m);
  for (const m of await getMessages(thread.id, limit)) byId.set(m.id, m);
  return [...byId.values()]
    .sort((a, b) => a.timestamp.getTime() - b.timestamp.getTime())
    .slice(-limit);
}
