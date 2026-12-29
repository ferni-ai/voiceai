/**
 * A member's email reply, kept on their conversation thread like a text, so a
 * later call or text knows it.
 *
 * @module services/conversation-thread/inbound-email
 */
import { getCanonicalPersonaId } from '../../personas/identity/index.js';
import { writeHeld } from '../../utils/minor-care.js';
import { addMessage, getOrCreateThread } from './thread-manager.js';
import { saveMessage } from './thread-persistence.js';

/** Throws when it couldn't be saved, so the caller reads the email again later. */
export async function keepInboundEmail(email: {
  userId: string;
  /** Who they answered: the persona whose email it was. */
  personaId: string;
  outreachId: string;
  text: string;
}): Promise<void> {
  const { userId, outreachId, text } = email;
  const agentId = getCanonicalPersonaId(email.personaId);
  const thread = await getOrCreateThread(userId, 'email', agentId, {
    triggerType: 'reply_to_outreach',
    outreachId,
  });
  const added = await addMessage(thread.id, {
    role: 'user',
    channel: 'email',
    direction: 'inbound',
    content: text,
    timestamp: new Date(),
    metadata: { outreachId },
  });
  // addMessage saves in the background; the same document again, waited for (never for a held caller)
  if (!writeHeld(userId) && !(await saveMessage(userId, added))) throw new Error('reply not saved');
}
