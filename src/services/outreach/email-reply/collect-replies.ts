/**
 * EMAIL_INBOUND: reads new messages in the reply mailbox and keeps each real
 * reply on the member's conversation thread. EMAIL_REPLY: also answers it.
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
import { emailThreadOf } from '../../conversation-thread/index.js';
import { sendGatedAppEmail } from '../delivery/index.js';
import { sharedHeldStrict } from '../minor-care-shared-hold.js';
import { verifiedEmailOrThrow } from '../verified-email.js';
import { answerReply, type Answer } from './answer-reply.js';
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

async function respond(reply: EmailReply, owner: ReplyTokenOwner): Promise<Outcome> {
  const held = await sharedHeldStrict(owner.userId);
  const answering = flagOn('EMAIL_REPLY');
  if (held && !answering) return 'held';
  const thread = held ? undefined : await emailThreadOf(owner);
  if (!answering) {
    await thread?.keepTheirs(reply.text);
    return 'kept';
  }
  const answer = await answerReply({
    ...{ userId: owner.userId, personaId: owner.personaId, text: reply.text, held },
    ...{ earlier: thread?.earlier ?? [], answersToday: thread?.answersToday ?? 0 },
  });
  // Saved before it is answered, so a failed save is tried again without a second answer;
  // a crisis reply waits for nothing.
  const crisis = 'text' in answer && answer.crisis === true;
  if (!crisis) await thread?.keepTheirs(reply.text);
  if ('silent' in answer) return answer.silent;
  const sent = await send(answer.text, reply, owner);
  if (crisis && !sent) throw new Error('crisis reply not sent');
  const keep = async (): Promise<void> => {
    if (crisis) await thread?.keepTheirs(reply.text);
    if (sent) await thread?.keepAnswer(answer.text);
  };
  await keep().catch((error: unknown) =>
    log.warn({ error: String(error) }, 'An answered email was not kept on its thread')
  );
  if (!sent) return 'not_sent';
  return crisis ? 'crisis_answered' : 'answered';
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
