/**
 * Sends what goes back to a member's email, in the same email thread. Never quotes them.
 *
 * @module services/outreach/email-reply/send-answer
 */
import { getPersonaDisplayName } from '../../../personas/identity/index.js';
import { createLogger } from '../../../utils/safe-logger.js';
import { sendGatedAppEmail } from '../delivery/index.js';
import type { EmailReply } from './read-reply.js';
import { privateReplyAddress } from './reply-address.js';
import type { ReplyTokenOwner } from './reply-token-store.js';

const log = createLogger({ module: 'email-replies' });

/** `subject` is the one they wrote under, which they may have typed. True once it was sent. */
export async function sendAnswer(
  text: string,
  to: EmailReply,
  owner: ReplyTokenOwner,
  subject: string = to.subject
): Promise<boolean> {
  const line = subject.replace(/\s+/g, ' ') || 'Your email';
  const { ok } = await sendGatedAppEmail({
    to: to.from,
    subject: /^re:/i.test(line) ? line : `Re: ${line}`,
    text,
    fromName: `${getPersonaDisplayName(owner.personaId)} from Ferni`,
    replyTo: await privateReplyAddress(to.from, owner),
    answers: to.messageId ? { messageId: to.messageId, references: to.references } : undefined,
    kind: 'transactional',
    metadata: { ...owner },
  });
  return ok;
}

/** It went out, so a failed save must not send it again. */
export async function keepAfterSending(keep: () => Promise<void> | undefined): Promise<void> {
  try {
    await keep();
  } catch (error) {
    log.warn({ error: String(error) }, 'An answered email was not kept on its thread');
  }
}
