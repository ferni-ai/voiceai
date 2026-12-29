/**
 * What goes back to a member's email, by the rules of a text (sms-reply/sms-reply.ts).
 * First to decide wins:
 * 1. The crisis read, before any read of their data: the crisis reply. It runs on
 *    every reply we read (EMAIL_INBOUND); the rest is EMAIL_REPLY's.
 * 2. "Stop emailing me": nothing, and Ferni starts no more emails.
 * 3. Within 14 days of a crisis: the fixed warm reply, never a model's words.
 * 4. Too many answers in a day or an hour: nothing. Two mail robots could
 *    otherwise answer each other for ever.
 * 5. The model, without tools. With crisis guidance the answer carries 988.
 *
 * Throws when something can't be read: the email is tried again later.
 *
 * @module services/outreach/email-reply/answer-reply
 */
import type { TypedTurn } from '../../../agents/personas/crisis-gate-text.js';
import { CRISIS_QUIET_MS } from '../../messaging/policy.js';
import { readOutreachConsent, writeOutreachConsent } from '../outreach-consent.js';
import { SMS_CRISIS_REPLY } from '../sms-crisis-screen.js';
import { defaultSmsReplyReads, type SmsReplyReads } from '../sms-reply/sms-reply-reads.js';
import { SMS_AFTER_CRISIS_REPLY } from '../sms-reply/sms-reply-text.js';
import { answerText, emailPrompt } from './answer-words.js';

const MAX_ANSWERS_A_DAY = 5;
const MODEL_MS = 30_000;

export interface EmailToAnswer {
  userId: string;
  personaId: string;
  text: string;
  /** A caller held under 18: the care note, no recall. */
  held: boolean;
  earlier: readonly TypedTurn[];
  /** How many emails Ferni answered on this thread in the last day. */
  answersToday: number;
  /** From the crisis read (screenReply): the answer follows it and carries 988. */
  guidanceNote?: string;
}

export type Answer = { text: string } | { silent: 'opted_out' | 'too_many' | 'no_answer' };

export type AnswerReads = Omit<SmsReplyReads, 'refusal'> & {
  stopEmails: (userId: string) => Promise<void>;
};

const defaultReads: AnswerReads = {
  ...defaultSmsReplyReads,
  async stopEmails(userId) {
    const { channels } = await readOutreachConsent(userId);
    await writeOutreachConsent(userId, { channels: channels.filter((c) => c !== 'email') });
  },
};

const STOP_EMAILS =
  /^(?:please )?(?:unsubscribe(?: me)?|(?:stop|quit) (?:e-?mailing|sending)(?: me)?(?: (?:these )?e-?mails)?|(?:no more|stop(?: the| these| all)?) e-?mails)(?: please)?$/;

/** One line of the email asks for no more emails, or "stop" is all it says. */
function asksToStop(text: string): boolean {
  const lines = text.split(/[.!?;\n]+/).map((line) => line.trim().toLowerCase());
  const said = lines.filter(Boolean);
  return (said.length === 1 && said[0] === 'stop') || said.some((line) => STOP_EMAILS.test(line));
}

/** The crisis read of a text, on every reply: the crisis reply, or guidance for an answer. */
export async function screenReply(
  email: Pick<EmailToAnswer, 'text' | 'earlier' | 'held'>
): Promise<{ crisisReply?: string; guidanceNote?: string }> {
  const { readTypedMessageForCrisis } =
    await import('../../../agents/personas/crisis-gate-text.js');
  const read = await readTypedMessageForCrisis(email.text, email.earlier);
  if (read.action === 'guide') return { guidanceNote: read.guidanceNote };
  if (read.action !== 'replace') return {};
  const care = { lifeline: true, held: email.held };
  return { crisisReply: answerText(SMS_CRISIS_REPLY, care) ?? SMS_CRISIS_REPLY };
}

/** EMAIL_REPLY: what the persona answers a reply the crisis read let through. */
export async function answerReply(
  email: EmailToAnswer,
  reads: AnswerReads = defaultReads,
  now: Date = new Date()
): Promise<Answer> {
  const { userId, text, held, earlier, guidanceNote } = email;
  if (asksToStop(text)) {
    await reads.stopEmails(userId);
    return { silent: 'opted_out' };
  }
  const lifeline = guidanceNote !== undefined;
  const lastCrisisAt = await reads.lastCrisisAt(userId, now);
  if (lastCrisisAt && now.getTime() - lastCrisisAt.getTime() < CRISIS_QUIET_MS) {
    return { text: answerText(SMS_AFTER_CRISIS_REPLY, { lifeline: true, held }) ?? '' };
  }
  // Never holds back an answer the crisis read asked for, as in a text
  if (!lifeline) {
    const full = email.answersToday >= MAX_ANSWERS_A_DAY || !(await reads.reserveReply(userId));
    if (full) return { silent: 'too_many' };
  }
  const [identity, recalled] = await Promise.all([
    reads.identity(email.personaId),
    held ? { note: null } : reads.recall(userId, text),
  ]);
  const parts = { identity, held, recall: recalled.note, earlier, message: text, guidanceNote };
  const { system, contents } = emailPrompt(parts);
  const written = await reads.generate(system, contents, AbortSignal.timeout(MODEL_MS));
  const answer = answerText(written || (lifeline ? SMS_AFTER_CRISIS_REPLY : ''), {
    lifeline,
    held,
  });
  return answer ? { text: answer } : { silent: 'no_answer' };
}
