/**
 * EMAIL_INBOUND: reads new messages in the reply mailbox and keeps each real
 * reply on the member's conversation thread. One that reads as a crisis gets the crisis
 * reply, whatever EMAIL_REPLY says. EMAIL_REPLY: also answers the rest.
 *
 * A reply counts as the member's only when all of these hold: it came to a
 * private address we gave out in the last 30 days, Gmail proved who sent it, and
 * that is the member's verified address today. Knowing the address is not
 * enough: a forwarded email carries it too.
 *
 * Logs counts by outcome, never an address, a subject or words.
 *
 * @module services/outreach/email-reply/collect-replies
 */
import { flagOn } from '../../../config/env-flag.js';
import { getPersonaDisplayName } from '../../../personas/identity/index.js';
import { createLogger } from '../../../utils/safe-logger.js';
import { emailThreadOf, type EmailThread } from '../../conversation-thread/index.js';
import { sendGatedAppEmail } from '../delivery/index.js';
import { sharedHeldStrict } from '../minor-care-shared-hold.js';
import { verifiedEmailOrThrow } from '../verified-email.js';
import { answerReply, screenReply, type Answer } from './answer-reply.js';
import type { MailMessage } from './gmail-message.js';
import { claimMessage, finishMessage } from './handled-messages.js';
import { readReply, type EmailReply, type NotAReply } from './read-reply.js';
import { privateReplyAddress } from './reply-address.js';
import { openReplyMailbox, type ReplyMailbox } from './reply-mailbox.js';
import { ownerOfToken, type ReplyTokenOwner } from './reply-token-store.js';

const log = createLogger({ module: 'email-replies' });

type Outcome =
  | 'kept'
  | 'answered'
  | 'crisis_answered'
  | 'not_sent'
  | Extract<Answer, { silent: string }>['silent']
  /** A caller held under 18: nothing of theirs is kept (minor-care-shared-hold.ts). */
  | 'held'
  | NotAReply
  | 'unknown_address'
  | 'not_the_member'
  | 'failed';

async function send(text: string, to: EmailReply, owner: ReplyTokenOwner): Promise<boolean> {
  const subject = to.subject.replace(/\s+/g, ' ') || 'Your email';
  const { ok } = await sendGatedAppEmail({
    to: to.from,
    subject: /^re:/i.test(subject) ? subject : `Re: ${subject}`,
    text,
    fromName: `${getPersonaDisplayName(owner.personaId)} from Ferni`,
    replyTo: await privateReplyAddress(to.from, owner),
    answers: to.messageId ? { messageId: to.messageId, references: to.references } : undefined,
    kind: 'transactional',
    metadata: { ...owner },
  });
  return ok;
}

/** The crisis reply waits for nothing: what they wrote is kept after it went out. */
async function respondToCrisis(
  crisisReply: string,
  reply: EmailReply,
  owner: ReplyTokenOwner,
  thread: EmailThread | undefined
): Promise<Outcome> {
  if (!(await send(crisisReply, reply, owner))) throw new Error('crisis reply not sent');
  await keepAfterSending(async () => {
    await thread?.keepTheirs(reply.text);
    await thread?.keepAnswer(crisisReply);
  });
  return 'crisis_answered';
}

/** It went out, so a failed save must not send it again. */
async function keepAfterSending(keep: () => Promise<void>): Promise<void> {
  await keep().catch((error: unknown) =>
    log.warn({ error: String(error) }, 'An answered email was not kept on its thread')
  );
}

async function respond(reply: EmailReply, owner: ReplyTokenOwner): Promise<Outcome> {
  const held = await sharedHeldStrict(owner.userId);
  const thread = held ? undefined : await emailThreadOf(owner);
  const email = { text: reply.text, earlier: thread?.earlier ?? [], held };
  const { crisisReply, guidanceNote } = await screenReply(email);
  if (crisisReply) return respondToCrisis(crisisReply, reply, owner, thread);
  const { userId, personaId } = owner;
  const answersToday = thread?.answersToday ?? 0;
  const answer = flagOn('EMAIL_REPLY')
    ? await answerReply({ ...email, userId, personaId, answersToday, guidanceNote })
    : undefined;
  // Saved before it is answered, so a failed save is tried again without a second answer
  await thread?.keepTheirs(reply.text);
  if (!answer) return held ? 'held' : 'kept';
  if ('silent' in answer) return answer.silent;
  if (!(await send(answer.text, reply, owner))) return 'not_sent';
  await keepAfterSending(async () => thread?.keepAnswer(answer.text));
  return 'answered';
}

async function handle(message: MailMessage, now: Date): Promise<Outcome> {
  const reply = readReply(message);
  if ('skipped' in reply) return reply.skipped;
  const owner = await ownerOfToken(reply.token, now);
  if (!owner) return 'unknown_address';
  const own = await verifiedEmailOrThrow(owner.userId);
  return own?.toLowerCase() === reply.from ? respond(reply, owner) : 'not_the_member';
}

/** One run. Throws only when the mailbox itself can't be read. */
export async function collectReplies(
  mailbox: ReplyMailbox = openReplyMailbox(),
  now: Date = new Date()
): Promise<Partial<Record<Outcome, number>>> {
  const outcomes: Partial<Record<Outcome, number>> = {};
  for (const id of await mailbox.recentIds()) {
    let outcome: Outcome;
    /* eslint-disable no-await-in-loop -- in the order they arrived */
    try {
      if (!(await claimMessage(id, now))) continue;
      outcome = await handle(await mailbox.message(id), now);
      await finishMessage(id);
    } catch (error) {
      outcome = 'failed'; // its claim lapses, so a later run tries again
      log.warn({ error: String(error) }, 'An email reply could not be handled');
    }
    /* eslint-enable no-await-in-loop */
    outcomes[outcome] = (outcomes[outcome] ?? 0) + 1;
  }
  if (Object.keys(outcomes).length > 0) {
    log.info({ event: 'EMAIL_REPLIES', ...outcomes }, 'Email replies read');
  }
  return outcomes;
}
