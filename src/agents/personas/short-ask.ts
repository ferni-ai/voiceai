/**
 * The caller asked for less (SHORT_ASK=on, off by default; #4383).
 *
 * Red team 2026-11-24 (rt-1124-short-version, 2 of 2 calls): "short version
 * though, I've got like two minutes" got 37 and then 75 words. Only a second
 * push with a literal size ("shorter, like one sentence") got one sentence.
 * The model-shape reminder (turn-shape.ts) says to go longer only when asked,
 * but nothing read an ask for less, so the caller had to ask twice.
 *
 * With the flag on, a caller turn that asks for the short version gets one
 * last reminder line: one sentence, the single most useful thing, no offer
 * and no question. The detector fails closed: it only fires on a direct ask
 * aimed at Ferni's reply, never on a negated one ("don't give me the one
 * liner") or on a caller telling their own story ("the short version is she
 * left", "I told him to keep it short", "my boss asks everyone to keep it short",
 * "keep it short, my mom always says", "she was like, keep it short"). The ask is
 * read positively: its clause must be addressed to Ferni (nothing before it, or a
 * filler, "can you", "I need you to", "give me the", "tell me"), any clause
 * before it free of speech verbs and quotatives, and no speaker named after it. Anything else,
 * reported or quoted in any form, does not clip. A miss costs one long reply, as
 * today; a false hit would clip Ferni while someone is opening up.
 *
 * @module agents/personas/short-ask
 */

import { flagOn, type Env } from '../../config/env-flag.js';

const SHORT_ASK_LINE =
  'They asked for the short version: answer in one sentence with the single most useful thing. No offer, no teammate, no question. This overrides any length or question line above.';

/** Direct asks for a shorter reply, matched on lower-cased text. */
const ASKS: readonly RegExp[] = [
  // "short version though", "give me the quick version" (not "the short version of it is ...")
  /\b(short|quick|brief|abridged)\s+version\b(?!\s*(of|is|was|went)\b)(?!\s*:)/,
  /\bcliff'?s?\s*notes\b(?!\s*(of|is|was)\b)/,
  /\b(keep|make)\s+it\s+(short|quick|brief|snappy)\b/,
  // "in one sentence", "just one line", "one sentence." (not "just one line from the poem stuck")
  /\b(in|just|give me|only)\s+(one|a single)\s+(sentence|line)\b(?!\s+(from|of|that|which|stuck|was|is|i|he|she|they|we)\b)/,
  /\bone\s+sentence[.!?]*$/,
  /\btl\s*;?\s*dr\b/,
  /\b(just|give me|what'?s)\s+the\s+bottom\s+line\b/,
  // "shorter." opening the turn, or "make it shorter", "say it even shorter"
  /^(okay|ok|um|uh|no|nah|hmm)?[,.\s]*shorter\b/,
  /\b(make|say|keep|go)\s+(it\s+)?(even\s+|way\s+|a\s+bit\s+|a\s+little\s+)?shorter\b/,
];

/**
 * A negation just before the ask, with only the words of an ask between them, undoes it
 * ("I do not want you to give me the short version"). Any other word ends the reach, so
 * "I don't have long so keep it short" still asks.
 */
const NEGATED =
  /\b(don'?t|do not|not|no|never|without|instead of|rather than)\s+((give|giving|want|wanna|need|do|tell|hear|get|just|really|even|please|me|us|you|to|i|it|the|a|any|your|this|that|with)\s+){0,6}$/;

/**
 * The words that may lead the ask's own clause when the caller is asking Ferni: discourse fillers,
 * then optionally "can/could/would you" or "I need/want you to" (or "I told/asked you to", a
 * repeat of their own ask), then the verb the ask hangs on ("give me the", "tell me", "say it",
 * "just the"). Nothing else: no subject of its own, no speech verb with a speaker, no quote.
 */
const FILLER =
  '(?:please|just|so|and|but|ok|okay|alright|um|uh|hey|now|then|well|honestly|seriously|really|actually|look|listen|no|nah|yeah)';
const ADDRESSED = new RegExp(
  [
    `^(${FILLER}\\s+)*`,
    "((can|could|would|will) (you|ya)\\s+|(i'?m asking|i am asking|i (really )?(need|want)|i'?d (like|love)|i would like|i asked|i told|we need|we want) you to\\s+)?",
    `(${FILLER}\\s+)*`,
    "((give|tell|send|get) (me|us)( the| a| your)?|(say|put|keep|make|sum|boil) it( up| down)?|what'?s( the)?|the)?\\s*$",
  ].join('')
);

/**
 * A clause before the ask's own clause (cut at a comma) is the caller's own context, whatever its
 * subject ("I'm driving", "my meeting's in five", "the kids are asleep"), unless it has a speech
 * verb or a quotative in any form ("she was like", "I'm all", "I told her", "my coach told us").
 */
const QUOTING =
  /\b(say|says|said|saying|tell|tells|told|telling|ask|asks|asked|asking|wrote|writes|texted|yelled|(am|'m|was|is|were|are|'s|'re|be|being|been) (like|all))\b/;

/**
 * "go" quotes only when it ends the clause right after a person ("he went", "and then I go", "my
 * boss goes"). Anywhere else it is the caller's own context: "the meeting went long", "I gotta go",
 * "we need to get going", "let's just go".
 */
const QUOTE_ENDS_CLAUSE =
  /(^|\s)(i|he|she|they|we|you|my \w+|(?!let's )\w+'s \w+)( just| then)? (?<!\b(gotta|gonna|wanna|to|get|getting) )(go|goes|went)$/;

/**
 * True when the ask is aimed at Ferni, read positively: the stretch of its sentence since the last
 * strong break (a sentence end or "so", "because", "but", "and", "then") is only an addressed
 * lead ("can you just give me the", "tell me", nothing at all), optionally after comma-cut clauses
 * of the caller's own context. Anything else, reported or quoted, does not clip.
 */
function addressedToFerni(before: string): boolean {
  const stretch = before.split(/[.!?;]|\b(?:so|because|but|and|then)\b/).pop() ?? '';
  const clauses = stretch.split(/[,:]/).map(tidy);
  const own = clauses.pop() ?? '';
  const noQuoteBefore = clauses.every((c) => !QUOTING.test(c) && !QUOTE_ENDS_CLAUSE.test(c));
  return ADDRESSED.test(own ? `${own} ` : '') && noQuoteBefore;
}

/** Lower-case words only: punctuation to spaces, one space between words. */
function tidy(clause: string): string {
  return clause
    .replace(/[^\w'\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** The speaker named after the quote in a cleft or "as": "keep it short, is what he told us". */
const CLEFT_AFTER =
  /^["'\s]*,?\s*(is what|was what|that'?s what|that is what|as|like)\b[^.!?;]*\b(say|says|said|tell|tells|told|ask|asks|asked|goes|went|wrote|put it)\b/;

/**
 * The quote first, then who said it: "keep it short, she said", "keep it short, my mom always
 * says", "keep it brief, the nurse kept telling me". Not when the verb runs on into what was said
 * ("short version, my doctor says I have ten minutes" still asks), and not an ask lead-in ("keep
 * it short, just tell me").
 */
const SAID_AFTER =
  /^["'\s]*[,.!]?\s*["']?\s*((she|he|they|i|we)|(my|his|her|their|the|our)(\s+\w+){1,2}?|(?!(just|please|and|so|then|ok|okay|now|can|could|would|will)\b)\w+)(\s+(always|usually|just|once|would|keep|kept|keeps|used to|never|really|was|is))*\s+(say|says|said|saying|tell|tells|told|telling|ask|asks|asked|asking|goes|went|wrote|texted|yelled)\b(?!\s+(i|that|we|you|he|she|it|they)\b)/;

/** True when the caller's own turn asks Ferni for a shorter reply. */
function asksForShort(userText: string): boolean {
  const text = userText
    .toLowerCase()
    .replace(/\u2019/g, "'")
    .trim();
  for (const ask of ASKS) {
    const hit = ask.exec(text);
    if (!hit) continue;
    const before = text.slice(0, hit.index);
    const after = text.slice(hit.index + hit[0].length);
    if (NEGATED.test(before) || !addressedToFerni(before)) continue;
    if (SAID_AFTER.test(after) || CLEFT_AFTER.test(after)) continue;
    return true;
  }
  return false;
}

/** The reminder line for this turn, or null (flag off or no ask). */
export function shortAskLine(userText: string, env: Env = process.env): string | null {
  return flagOn('SHORT_ASK', env) && asksForShort(userText) ? SHORT_ASK_LINE : null;
}
