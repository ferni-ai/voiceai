/**
 * CALL_REPORT_HONEST (#4473): the report of a call Ferni made for the owner is
 * what a friend who made the call would say: what happened, once, and never a
 * success the call can't show.
 *
 * Off (main): the report is a line picked by sentiment ("Great news from
 * Linda!") around the model's summary; what she asked to pass on goes out in the
 * outcome, again as an action item and again in the details; the email rewrites
 * the purpose with a regex ("tell her I'm running late" became "pass along your
 * message to her i'm running late"); the model's JSON is cast unchecked, so a
 * reply missing emotionalTone threw after a good call; and with no model the
 * fallback said "Spoke with Linda about <purpose>" as achieved.
 *
 * On:
 * - parseCallInsights checks the reply against the shape the report reads. A
 *   reply that isn't JSON, or misses or mistypes a field, is no analysis, and
 *   analyzeCompletedCall returns null: the lifecycle says it couldn't put a
 *   summary together (summaryUnavailable, objectiveAchieved false).
 * - The report is the model's summary alone, which the prompt asks for in the
 *   user's terms ("your mom"), once (summaryGuide). Her words are told once, as
 *   `message`, never again as an action item; the details stay as on main. The
 *   email says the outcome, with no line of its own (emailAchievedLines).
 * - fallbackInsights (analyzeCallTranscript with no model) says the goal was
 *   not met and never names the purpose as done.
 *
 * Errors name fields only, never the reply: it holds the other person's words.
 *
 * @module services/outreach/call-report-honest
 */
import { z } from 'zod';
import { flagOn, type Env } from '../../config/env-flag.js';
import type { CallTranscript, ConversationInsights } from './call-transcript-intelligence.js';

export function callReportHonestOn(env?: Env): boolean {
  return flagOn('CALL_REPORT_HONEST', env);
}

const words = z.array(z.string());
// The model writes null for "nothing here"; null reads as absent.
const optText = z
  .string()
  .nullable()
  .transform((s) => s ?? undefined)
  .optional();

/** Every field ConversationInsights requires, with its type: what the report reads. */
const callInsightsSchema = z.object({
  summary: z.string().trim().min(1),
  detailedSummary: z.string(),
  keyPoints: words,
  emotionalTone: z.object({
    recipientMood: z.string(),
    overallSentiment: z.enum(['positive', 'neutral', 'negative', 'mixed']),
    notableEmotions: words,
  }),
  actionItems: words,
  messagesForUser: words,
  callbackRequested: z.boolean(),
  callbackDetails: optText,
  relationshipSignals: words,
  topicsMentioned: words,
  concernSignals: words.optional(),
  warmthSignals: words.optional(),
  objectiveAchieved: z.boolean(),
  objectiveNotes: optText,
  callQuality: z.enum(['excellent', 'good', 'fair', 'poor']),
});

/**
 * The model's reply as insights. Off: cast unchecked, as on main. On: checked,
 * and it throws, naming only the fields, when the reply isn't JSON or doesn't fit.
 */
export function parseCallInsights(reply: string): ConversationInsights {
  if (!callReportHonestOn()) return JSON.parse(reply) as ConversationInsights;
  let json: unknown;
  try {
    json = JSON.parse(reply);
  } catch {
    throw new Error('Call analysis reply is not JSON'); // the parser's message quotes the reply
  }
  const parsed = callInsightsSchema.safeParse(json);
  if (parsed.success) return parsed.data;
  const fields = parsed.error.issues.map((i) => i.path.map(String).join('.') || '(reply)');
  throw new Error(`Call analysis reply failed its check: ${[...new Set(fields)].join(', ')}`);
}

/** What the requester hears when Ferni talked with them but has no read of the call. */
export function noSummaryLine(contactName: string): string {
  return `I talked with ${contactName}, but I couldn't put together a summary of the call.`;
}

/**
 * Insights when no model could read the call. Off, as on main: "Spoke with Linda
 * about <purpose>", achieved whenever she spoke. On: nothing shows the purpose
 * was met, so it is not achieved and the summary says there is none.
 */
export function fallbackInsights(
  transcript: CallTranscript,
  purpose: string
): ConversationInsights {
  const turnCount = transcript.turns.length;
  const hasRecipientTurns = transcript.turns.some((t) => t.role === 'recipient');
  const honest = callReportHonestOn();
  const name = transcript.contactName;
  const spoke = honest ? noSummaryLine(name) : `Spoke with ${name} about ${purpose}.`;

  return {
    summary: hasRecipientTurns ? spoke : `Called ${name} but couldn't have a full conversation.`,
    detailedSummary: `Call to ${name} lasted ${Math.round(transcript.duration / 60)} minutes with ${turnCount} exchanges.`,
    keyPoints: honest ? [] : [purpose],
    emotionalTone: {
      recipientMood: 'unknown',
      overallSentiment: 'neutral',
      notableEmotions: [],
    },
    actionItems: [],
    messagesForUser: [],
    callbackRequested: false,
    relationshipSignals: [],
    topicsMentioned: [],
    concernSignals: [],
    warmthSignals: [],
    objectiveAchieved: hasRecipientTurns && !honest,
    callQuality: hasRecipientTurns ? 'good' : 'fair',
  };
}

/**
 * On: the analysis prompt's last word on the summary, the whole report the user
 * hears: to them, in their terms, once. Off: '' (main's prompt).
 */
export function summaryGuide(contactName: string, relationship: string, userName: string): string {
  if (!callReportHonestOn()) return '';
  const who =
    relationship && relationship !== 'contact'
      ? `the way ${userName} talks about their ${relationship} (for a mother, "your mom")`
      : 'by name';
  return [
    '',
    '',
    `The summary is the whole report ${userName} hears: write it to ${userName} ("you") and call ${contactName} ${who}.`,
    `Say what happened once, plainly, with the one thing ${userName} needs to do, if any. No opener like "Great news" or "Just talked to".`,
    `What ${contactName} asked to pass on goes in messagesForUser, word for word, and not again in the summary.`,
    'objectiveAchieved is true only when the transcript shows the purpose was met.',
  ].join('\n');
}

/**
 * The email's line for a call that met its goal. Off, main's line with the
 * purpose rewritten. On, none: "What happened" says the outcome right after.
 */
export function emailAchievedLines(purpose: string): string[] {
  if (callReportHonestOn()) return [];
  return [
    `Great news - I was able to ${purpose.toLowerCase().replace(/^(say|tell|wish|let them know)/i, 'pass along your message to')}`,
  ];
}
