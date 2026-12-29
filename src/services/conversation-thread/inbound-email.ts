/**
 * A member's emails with Ferni on their conversation thread, like their texts,
 * so a later call or text knows them.
 *
 * @module services/conversation-thread/inbound-email
 */
import { getCanonicalPersonaId } from '../../personas/identity/index.js';
import { writeHeld } from '../../utils/minor-care.js';
import { latestMessages } from './latest-messages.js';
import { addMessage, getOrCreateThread } from './thread-manager.js';
import { saveMessage } from './thread-persistence.js';
import type { ThreadMessage } from './types.js';

const DAY_MS = 24 * 3600_000;
/** The messages before this one that an answer sees, on any channel. */
const EARLIER = 6;
/** Enough to count a day's answers. */
const LOOK_BACK = 50;

export interface EmailThread {
  /** What was said before, oldest first. */
  earlier: { from: 'person' | 'agent'; text: string }[];
  /** Emails Ferni wrote on this thread in the last day. */
  answersToday: number;
  /** Both throw when it couldn't be saved. */
  keepTheirs: (text: string) => Promise<void>;
  keepAnswer: (text: string) => Promise<void>;
}

/** The thread a member's email belongs to; `personaId` is whose email they answered. */
export async function emailThreadOf(email: {
  userId: string;
  personaId: string;
  outreachId: string;
}): Promise<EmailThread> {
  const { userId, outreachId } = email;
  const agentId = getCanonicalPersonaId(email.personaId);
  const thread = await getOrCreateThread(userId, 'email', agentId, {
    triggerType: 'reply_to_outreach',
    outreachId,
  });
  const before = await latestMessages(thread, LOOK_BACK);
  const keep = async (
    from: Pick<ThreadMessage, 'role' | 'agentId' | 'direction'>,
    content: string
  ): Promise<void> => {
    const rest = { channel: 'email', timestamp: new Date(), metadata: { outreachId } } as const;
    const added = await addMessage(thread.id, { ...from, ...rest, content });
    // addMessage saves in the background; the same document again, waited for (never for a held caller)
    if (!writeHeld(userId) && !(await saveMessage(userId, added))) throw new Error('not saved');
  };
  return {
    earlier: before
      .filter((m) => m.role !== 'system')
      .slice(-EARLIER)
      .map((m) => ({ from: m.role === 'user' ? 'person' : 'agent', text: m.content })),
    answersToday: before.filter(
      (m) =>
        m.role === 'agent' && m.channel === 'email' && Date.now() - m.timestamp.getTime() < DAY_MS
    ).length,
    keepTheirs: async (text) => keep({ role: 'user', direction: 'inbound' }, text),
    keepAnswer: async (text) => keep({ role: 'agent', agentId, direction: 'outbound' }, text),
  };
}
