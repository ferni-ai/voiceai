/**
 * Whether the caller asks about a call Ferni was asked to make: "did you call my
 * dad?", "how did it go with my mom?", "what did Sam say?", "did she pick up?".
 * One reader for the narration guard (agents/personas/call-narration.ts, which
 * names the person as the call records do) and the tools that answer such a
 * question from the records (memory/recall-call-records.ts).
 *
 * @module tools/domains/telephony/call-asked
 */

/** The caller asks Ferni about a call he was asked to make; the group names the person, if any. */
const ASKED_ABOUT = [
  /\bhow(?:'d| did| was) (?:it|things|that|the call|your call) go(?:ing)? with (?:my |the |your )?([a-z]+)/i,
  /\bhow(?:'d| did) (?:the |that |your )?call (?:with|to) (?:my |the |your )?([a-z]+)/i,
  /\bdid you (?:ever |get to |manage to )?(?:call|ring|phone|reach|get (?:a ?)?hold of|get through to|talk to|speak (?:to|with)) (?:my |the )?([a-z]+)/i,
  /\bwhat did (?:my |the )?([a-z]+) (?:say|tell you)\b/i,
  /\bdid (?:my |the )?([a-z]+) (?:pick up|answer)\b/i,
];

const PRONOUN = /^(?:he|she|they|him|her|them)$/i;

/**
 * The caller asks about a call Ferni was to make: null, or the word that names the
 * person as said ("dad", "Sam"), absent for a pronoun ("did she pick up?").
 */
export function askedCallWord(words: string): { word?: string } | null {
  const text = words.replace(/[‘’]/g, "'");
  for (const re of ASKED_ABOUT) {
    const m = re.exec(text);
    if (!m || m[1].toLowerCase() === 'you') continue;
    return PRONOUN.test(m[1]) ? {} : { word: m[1] };
  }
  return null;
}

/**
 * The first line of a call-records answer given by a tool other than callStatus
 * (CALL_ASK_READS_RECORDS): the narration guard reads what follows it as callStatus's own.
 */
export const CALL_RECORDS_HEADER = 'From the call records, not memory.';
