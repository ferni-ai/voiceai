/**
 * Whether the caller asks about a call Ferni was asked to make: "did you call my
 * dad?", "how did it go with my mom?", "what did Sam say?", "did she pick up?".
 * One reader for the narration guard (agents/personas/call-narration.ts, which
 * names the person as the call records do) and the tools that answer such a
 * question from the records (memory/recall-call-records.ts).
 *
 * @module tools/domains/telephony/call-asked
 */

/**
 * The caller asks Ferni about a call he was asked to make; the group names the person, if any.
 * `sure`: only a call Ferni made fits ("did you call X", "how did the call with X go"). The
 * others also fit an everyday question about someone ("what did my doctor say?").
 */
const ASKED_ABOUT: ReadonlyArray<{ re: RegExp; sure: boolean }> = [
  {
    re: /\bhow(?:'d| did| was) (?:the call|your call) go(?:ing)? with (?:my |the |your )?([a-z]+)/i,
    sure: true,
  },
  {
    re: /\bhow(?:'d| did| was) (?:it|things|that) go(?:ing)? with (?:my |the |your )?([a-z]+)/i,
    sure: false,
  },
  {
    re: /\bhow(?:'d| did) (?:the |that |your )?call (?:with|to) (?:my |the |your )?([a-z]+)/i,
    sure: true,
  },
  {
    re: /\bdid you (?:ever |get to |manage to )?(?:call|ring|phone|reach|get (?:a ?)?hold of|get through to|talk to|speak (?:to|with)) (?:my |the )?([a-z]+)/i,
    sure: true,
  },
  { re: /\bwhat did (?:my |the )?([a-z]+) (?:say|tell you)\b/i, sure: false },
  { re: /\bdid (?:my |the )?([a-z]+) (?:pick up|answer)\b/i, sure: false },
];

const PRONOUN = /^(?:he|she|they|him|her|them)$/i;

/**
 * The caller asks about a call Ferni was to make: null, or the word that names the
 * person as said ("dad", "Sam"), absent for a pronoun ("did she pick up?"), and
 * whether only a call Ferni made fits the question (`sure`).
 */
export function askedCallWord(words: string): { word?: string; sure: boolean } | null {
  const text = words.replace(/[‘’]/g, "'");
  for (const { re, sure } of ASKED_ABOUT) {
    const m = re.exec(text);
    if (!m || m[1].toLowerCase() === 'you') continue;
    return PRONOUN.test(m[1]) ? { sure } : { word: m[1], sure };
  }
  return null;
}

/**
 * The first line of a call-records answer given by a tool other than callStatus
 * (CALL_ASK_READS_RECORDS): the narration guard reads what follows it as callStatus's own.
 */
export const CALL_RECORDS_HEADER = 'From the call records, not memory.';
