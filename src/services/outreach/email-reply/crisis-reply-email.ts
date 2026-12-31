/**
 * The one email that skips UnifiedActionGate (action-gate-bypass-rules.ts): the fixed crisis
 * reply to an email someone just wrote us. The gate holds every send during a crisis or for a
 * caller held under 18, and this is for exactly them.
 *
 * No caller gives it words: the body and the subject are made here, so nothing else can get
 * past the gate this way. Only send-answer.ts imports it (crisis-reply-email.test.ts).
 *
 * @module services/outreach/email-reply/crisis-reply-email
 */
import { getPersonaDisplayName } from '../../../personas/identity/index.js';
import type { EmailSendResult } from '../../../types/email-sender.js';
import { getEmailSender } from '../../email-transport/index.js';
import { SMS_CRISIS_REPLY } from '../sms-crisis-screen.js';
import { answerText } from './answer-words.js';

/** Never their own subject line, which shows on a lock screen. */
const SUBJECT = 'Re: Your email';

export interface CrisisReplyEmail {
  to: string;
  /** Held under 18: the same reply with the care note after it. */
  held: boolean;
  personaId?: string;
  replyTo?: string;
  /** The message it answers, by the ids in that message's headers. */
  answers?: { messageId: string; references: string };
}

const wordsFor = (held: boolean): string =>
  answerText(SMS_CRISIS_REPLY, { lifeline: true, held }) ?? SMS_CRISIS_REPLY;

/** What the mail transport said, and the words that were sent. */
export async function sendCrisisReplyEmail(
  email: CrisisReplyEmail
): Promise<EmailSendResult & { text: string }> {
  const { to, held, personaId, replyTo, answers } = email;
  const text = wordsFor(held);
  const sent = await getEmailSender().send({
    to,
    subject: SUBJECT,
    text,
    fromName: personaId && `${getPersonaDisplayName(personaId)} from Ferni`,
    replyTo,
    answers,
    kind: 'transactional',
  });
  return { ...sent, text };
}
