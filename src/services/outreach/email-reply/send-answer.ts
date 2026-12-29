/**
 * Sends what goes back to a member's email, in the same email thread. Never quotes them.
 *
 * @module services/outreach/email-reply/send-answer
 */
import { getPersonaDisplayName } from '../../../personas/identity/index.js';
import { createLogger } from '../../../utils/safe-logger.js';
import type { OutgoingEmail } from '../../../types/email-sender.js';
import { getEmailSender } from '../../email-transport/index.js';
import { sendGatedAppEmail } from '../delivery/index.js';
import type { EmailReply } from './read-reply.js';
import { privateReplyAddress } from './reply-address.js';
import type { ReplyTokenOwner } from './reply-token-store.js';

const log = createLogger({ module: 'email-replies' });

/** No owner: someone who isn't the member, so nothing in it says whose address they wrote to. */
async function inThread(
  text: string,
  to: EmailReply,
  subject: string,
  owner?: ReplyTokenOwner
): Promise<OutgoingEmail> {
  return {
    to: to.from,
    subject,
    text,
    fromName: owner && `${getPersonaDisplayName(owner.personaId)} from Ferni`,
    replyTo: owner && (await privateReplyAddress(to.from, owner)),
    answers: to.messageId ? { messageId: to.messageId, references: to.references } : undefined,
    kind: 'transactional',
    metadata: owner && { ...owner },
  };
}

/** Under the subject they wrote under. True once it was sent. */
export async function sendAnswer(
  text: string,
  to: EmailReply,
  owner: ReplyTokenOwner
): Promise<boolean> {
  const line = to.subject.replace(/\s+/g, ' ') || 'Your email';
  const subject = /^re:/i.test(line) ? line : `Re: ${line}`;
  const { ok } = await sendGatedAppEmail(await inThread(text, to, subject, owner));
  return ok;
}

/**
 * Straight to the mail transport: the action gate refuses every send during a crisis or for
 * a caller held under 18, and this reply is for exactly them. Never under their own subject
 * line, which shows on a lock screen. Throws when it did not go out, so it is tried again.
 */
export async function sendCrisisReply(
  text: string,
  to: EmailReply,
  owner?: ReplyTokenOwner
): Promise<void> {
  try {
    const email = await inThread(text, to, 'Re: Your email', owner);
    const { ok, error } = await getEmailSender().send(email);
    if (!ok) throw new Error(error ?? 'refused');
  } catch (error) {
    // Only the kind of error: a mail error can quote the address
    const reason = error instanceof Error ? error.name : 'unknown';
    log.error({ event: 'EMAIL_CRISIS_REPLY_NOT_SENT', reason }, 'A crisis reply was not sent');
    throw new Error('crisis reply not sent', { cause: error });
  }
}

/** It went out, so a failed save must not send it again. */
export async function keepAfterSending(keep: () => Promise<void> | undefined): Promise<void> {
  try {
    await keep();
  } catch (error) {
    log.warn({ error: String(error) }, 'An answered email was not kept on its thread');
  }
}
