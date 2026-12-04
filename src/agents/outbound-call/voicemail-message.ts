/**
 * CALL_VOICEMAIL_THEIR_WORDS: the message lines of a personal voicemail Ferni
 * leaves on someone's behalf (call-opening.ts voicemailInstructions builds the
 * rest: the hello, the AI disclosure, "no need to call back", the goodbye).
 *
 * Before, every personal voicemail said "it's nothing urgent", even "tell her
 * the flight lands at 5", and the user's words were read out as a reason for
 * calling ("why Sam wanted to reach them: tell her I love her"). Now Ferni
 * passes on what the user wants the person to hear, the way they meant it, and
 * says "nothing urgent" only for a check-in or a call with no stated aim whose
 * words carry no clock.
 *
 * @module agents/outbound-call/voicemail-message
 */

import type { OutboundParties } from '../../services/outreach/opening-line.js';

/** What the dispatch says the call is for: a CallObjective ('check_in'), or its own words. */
export interface VoicemailIntent {
  objective: string;
}

/** A check-in, or a call with no stated aim: nothing rides on a quick reply. */
const UNHURRIED_OBJECTIVES = new Set(['check_in', 'general']);

/** "Not urgent" says the opposite of urgent, so it is dropped before the check. */
const NOT_URGENT = /\b(?:not|no|nothing)\s+urgent\b/gi;

/**
 * Words that put a clock on a message, matched as whole words: a day or a time
 * ("tonight", "at 5", "6:30", "5pm"), a landing, running late, or "urgent".
 */
const TIME_SENSITIVE =
  /\b(?:today|tonight|tomorrow|asap|urgent|urgently|emergency|hospital|lands|landing)\b|\bright (?:now|away)\b|\brunning late\b|\bat \d{1,2}\b|\b\d{1,2}(?::\d{2})?\s?(?:am|pm)\b|\b\d{1,2}:\d{2}\b/i;

function isTimeSensitive(words: string): boolean {
  return TIME_SENSITIVE.test(words.replace(NOT_URGENT, ''));
}

/** The person the voicemail is for, by name when Ferni knows it. */
function listenerOf({ recipientName, relation, sponsorName }: OutboundParties): string {
  if (recipientName) return recipientName;
  return relation && sponsorName ? `${sponsorName}'s ${relation}` : 'the person you called';
}

/**
 * The user's words, passed on the way they meant them, then "nothing urgent"
 * only when that is true. `sponsor` is the user as the voicemail names them.
 */
export function voicemailInTheirWords(
  parties: OutboundParties,
  sponsor: string,
  purpose: string,
  intent: VoicemailIntent
): string[] {
  const listener = listenerOf(parties);
  const unhurried = UNHURRIED_OBJECTIVES.has(intent.objective) && !isTimeSensitive(purpose);
  return [
    `- What ${sponsor} wants ${listener} to hear, passed on warmly the way ${sponsor} meant it, in a sentence or two. ${sponsor}'s own words: "${purpose}". In them "I" means ${sponsor}, and "her", "him" or "them" means ${listener}. Say it to ${listener}, about ${sponsor}; don't read out the request or call it a reason for calling.`,
    ...(unhurried ? ["- That it's nothing urgent."] : []),
  ];
}
