/**
 * Sends what goes back to a member's email, in the same email thread. Never quotes them.
 *
 * @module services/outreach/email-reply/send-answer
 */
import { getPersonaDisplayName } from '../../../personas/identity/index.js';
import { createLogger } from '../../../utils/safe-logger.js';
import type { OutgoingEmail } from '../../../types/email-sender.js';
import { sendGatedAppEmail } from '../delivery/index.js';
import { sendCrisisReplyEmail } from './crisis-reply-email.js';
import type { EmailReply } from './read-reply.js';
import { addressWrittenTo, privateReplyAddress } from './reply-address.js';
import type { ReplyTokenOwner } from './reply-token-store.js';

const log = createLogger({ module: 'email-replies' });

const answered = ({ messageId, references }: EmailReply): OutgoingEmail['answers'] =>
  messageId ? { messageId, references } : undefined;

/** Under the subject they wrote under. True once it was sent. */
export async function sendAnswer(
  text: string,
  to: EmailReply,
  owner: ReplyTokenOwner
): Promise<boolean> {
  const line = to.subject.replace(/\s+/g, ' ') || 'Your email';
  const { ok } = await sendGatedAppEmail({
    to: to.from,
    subject: /^re:/i.test(line) ? line : `Re: ${line}`,
    text,
    fromName: `${getPersonaDisplayName(owner.personaId)} from Ferni`,
    replyTo: await privateReplyAddress(to.from, owner),
    answers: answered(to),
    kind: 'transactional',
    metadata: { ...owner },
  });
  return ok;
}

/**
 * Sends the fixed crisis reply and gives back its words. No owner: someone who isn't the
 * member, so nothing in it says whose address they wrote to, and what they write back comes
 * to that same address. Throws when it did not go out,
 * so it is tried again.
 */
export async function sendCrisisReply(
  to: EmailReply,
  held: boolean,
  owner?: ReplyTokenOwner
): Promise<string> {
  try {
    const { ok, error, text } = await sendCrisisReplyEmail({
      to: to.from,
      held,
      personaId: owner?.personaId,
      replyTo: owner ? await privateReplyAddress(to.from, owner) : addressWrittenTo(to.token),
      answers: answered(to),
    });
    if (!ok) throw new Error(error ?? 'refused');
    return text;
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
