/**
 * A member's email that reads as a crisis: the crisis reply goes out first, and everything
 * else (their opt-out, the quiet time, the thread) follows and can't hold it back.
 *
 * @module services/outreach/email-reply/answer-crisis
 */
import { flagModeOf } from '../../../config/env-flag.js';
import { createLogger } from '../../../utils/safe-logger.js';
import type { EmailThread } from '../../conversation-thread/index.js';
import { CRISIS_QUIET_MS } from '../../messaging/policy.js';
import { recordQuietHold } from '../minor-care-shared-hold.js';
import { asksToStop, stopEmails } from './stop-emails.js';
import type { EmailReply } from './read-reply.js';
import type { ReplyTokenOwner } from './reply-token-store.js';
import { keepAfterSending, sendCrisisReply } from './send-answer.js';
import { recordEmailCrisis } from '../typed-crisis-record.js';

const log = createLogger({ module: 'email-replies' });

/**
 * Outreach on every channel goes quiet, by the rule and the record of a crisis on a call
 * (CRISIS_QUIET_FROM_GATE). Held under 18: only a time, nothing about them.
 */
async function goQuiet(userId: string, held: boolean): Promise<void> {
  if (held) {
    if (flagModeOf('CRISIS_QUIET_FROM_GATE') !== 'on') return;
    await recordQuietHold(userId, Date.now() + CRISIS_QUIET_MS);
    return;
  }
  const { quietAfterCrisis } = await import('../../../agents/safety/crisis-quiet-window.js');
  quietAfterCrisis({ userData: { userId } }, { action: 'replace' });
}

/** Throws when the crisis reply did not go out, so the email is tried again. */
export async function answerCrisis(email: {
  reply: EmailReply;
  owner: ReplyTokenOwner;
  /** Undefined for a caller held under 18: nothing of theirs is kept. */
  thread: EmailThread | undefined;
}): Promise<void> {
  const { reply, owner, thread } = email;
  const held = thread === undefined;
  const said = await sendCrisisReply(reply, held, owner);
  const after = [goQuiet(owner.userId, held), recordEmailCrisis(owner.userId, held)];
  if (asksToStop(reply.text)) after.push(stopEmails(owner.userId));
  for (const step of await Promise.allSettled(after)) {
    if (step.status === 'rejected') {
      log.error({ error: String(step.reason) }, 'A step after a crisis reply failed');
    }
  }
  await keepAfterSending(async () => {
    await thread?.keepTheirs(reply.text);
    await thread?.keepAnswer(said);
  });
}
