/**
 * EMAIL_INBOUND: reads new messages in the reply mailbox and keeps each real
 * reply on the member's conversation thread. One that reads as a crisis gets the crisis
 * reply, and one that asks for no more emails turns them off, whatever EMAIL_REPLY says.
 * EMAIL_REPLY: also answers the rest.
 *
 * A reply counts as the member's only when all of these hold: it came to a
 * private address we gave out in the last 30 days, Gmail proved who sent it, and
 * that is the member's verified address today. Knowing the address is not
 * enough: a forwarded email carries it too. From anyone else Gmail proved, only a
 * crisis is answered, with the crisis reply alone, and nothing of theirs is kept.
 *
 * Logs counts by outcome, never an address, a subject or words.
 *
 * @module services/outreach/email-reply/collect-replies
 */
import { flagOn } from '../../../config/env-flag.js';
import { createLogger } from '../../../utils/safe-logger.js';
import { emailThreadOf } from '../../conversation-thread/index.js';
import { sharedHeldStrict } from '../minor-care-shared-hold.js';
import { verifiedEmailOrThrow } from '../verified-email.js';
import { answerReply, screenReply, type Answer } from './answer-reply.js';
import { answerCrisis } from './answer-crisis.js';
import type { MailMessage } from './gmail-message.js';
import { claimMessage, finishMessage } from './handled-messages.js';
import { readReply, type EmailReply, type NotAReply } from './read-reply.js';
import { openReplyMailbox, type ReplyMailbox } from './reply-mailbox.js';
import { ownerOfToken, type ReplyTokenOwner } from './reply-token-store.js';
import { keepAfterSending, sendAnswer, sendCrisisReply } from './send-answer.js';
import { asksToStop, stopEmails } from './stop-emails.js';

const log = createLogger({ module: 'email-replies' });

type Outcome =
  | 'kept'
  | 'answered'
  | 'crisis_answered'
  /** The same, to someone who isn't the member. */
  | 'crisis_answered_other'
  | 'opted_out'
  | 'not_sent'
  | Extract<Answer, { silent: string }>['silent']
  /** A caller held under 18: nothing of theirs is kept (minor-care-shared-hold.ts). */
  | 'held'
  | NotAReply
  | 'unknown_address'
  | 'not_the_member'
  | 'failed';

async function respond(reply: EmailReply, owner: ReplyTokenOwner): Promise<Outcome> {
  const held = await sharedHeldStrict(owner.userId);
  const thread = held ? undefined : await emailThreadOf(owner);
  const email = { text: reply.text, earlier: thread?.earlier ?? [], held };
  const { crisisReply, guidanceNote } = await screenReply(email);
  if (crisisReply) {
    await answerCrisis({ crisisReply, reply, owner, thread });
    return 'crisis_answered';
  }
  if (asksToStop(reply.text)) {
    await stopEmails(owner.userId);
    await thread?.keepTheirs(reply.text);
    return 'opted_out';
  }
  const { userId, personaId } = owner;
  const answersToday = thread?.answersToday ?? 0;
  const answer = flagOn('EMAIL_REPLY')
    ? await answerReply({ ...email, userId, personaId, answersToday, guidanceNote })
    : undefined;
  // Saved before it is answered, so a failed save is tried again without a second answer
  await thread?.keepTheirs(reply.text);
  if (!answer) return held ? 'held' : 'kept';
  if ('silent' in answer) return answer.silent;
  if (!(await sendAnswer(answer.text, reply, owner))) return 'not_sent';
  await keepAfterSending(async () => thread?.keepAnswer(answer.text));
  return 'answered';
}

/** Someone else with the address, or one we no longer know: only a crisis is answered. */
async function respondToOther<T extends Outcome>(
  reply: EmailReply,
  otherwise: T
): Promise<T | 'crisis_answered_other'> {
  const { crisisReply } = await screenReply({ text: reply.text, earlier: [], held: false });
  if (!crisisReply) return otherwise;
  await sendCrisisReply(crisisReply, reply);
  return 'crisis_answered_other';
}

async function handle(message: MailMessage, now: Date): Promise<Outcome> {
  const reply = readReply(message);
  if ('skipped' in reply) return reply.skipped;
  const owner = await ownerOfToken(reply.token, now);
  if (!owner) return respondToOther(reply, 'unknown_address');
  const own = await verifiedEmailOrThrow(owner.userId);
  if (own?.toLowerCase() !== reply.from) return respondToOther(reply, 'not_the_member');
  return respond(reply, owner);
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
