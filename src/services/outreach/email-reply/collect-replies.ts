/**
 * EMAIL_INBOUND: reads new messages in the reply mailbox and keeps each real
 * reply on the member's conversation thread.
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
import { createLogger } from '../../../utils/safe-logger.js';
import { keepInboundEmail } from '../../conversation-thread/index.js';
import { sharedHeldStrict } from '../minor-care-shared-hold.js';
import { verifiedEmailOrThrow } from '../verified-email.js';
import type { MailMessage } from './gmail-message.js';
import { claimMessage, finishMessage } from './handled-messages.js';
import { readReply, type NotAReply } from './read-reply.js';
import { openReplyMailbox, type ReplyMailbox } from './reply-mailbox.js';
import { ownerOfToken } from './reply-token-store.js';

const log = createLogger({ module: 'email-replies' });

type Outcome =
  | 'kept'
  /** A caller held under 18: nothing of theirs is kept (minor-care-shared-hold.ts). */
  | 'held'
  | NotAReply
  | 'unknown_address'
  | 'not_the_member'
  | 'failed';

async function handle(message: MailMessage, now: Date): Promise<Outcome> {
  const reply = readReply(message);
  if ('skipped' in reply) return reply.skipped;
  const owner = await ownerOfToken(reply.token, now);
  if (!owner) return 'unknown_address';
  const own = await verifiedEmailOrThrow(owner.userId);
  if (own?.toLowerCase() !== reply.from) return 'not_the_member';
  if (await sharedHeldStrict(owner.userId)) return 'held';
  await keepInboundEmail({ ...owner, text: reply.text });
  return 'kept';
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
