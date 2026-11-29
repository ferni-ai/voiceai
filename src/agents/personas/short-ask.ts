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
 * "keep it short, my mom always says"). Reported speech is read by shape (a speech
 * verb in any form, with a subject, governing the ask), not by a word list. A miss
 * costs one long reply, as today; a false hit would clip Ferni while someone is
 * opening up.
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

/** "Here's the short version", "I'll give you the quick version": the caller is telling. */
const TELLING =
  /\b(here'?s|here is|that'?s|this is|i'?ll give you|let me give you|i'?ll tell you|i'?ll do)\s+(the|a|my)\s*$/;

/** Every form of a verb that reports speech (say, tell, ask, want, write, ...). */
const SPEECH =
  /\b(say|says|said|saying|tell|tells|told|telling|ask|asks|asked|asking|goes|went|wants?|wanted|wanting|writes?|wrote|texts?|texted|yells?|yelled)\b/g;

/**
 * What may sit between a speech verb and the ask it governs: nothing or a bare listener ("says
 * keep it short", "he goes, make it shorter", "tells me keep it short"), or a few words ending in
 * "to" ("tells me to", "asks everyone to", "told my manager twice to"). Anything else ("the
 * meeting went long, keep it short") means the verb is not reporting the ask.
 */
const GOVERNS =
  /^((me|him|her|us|them|you|everyone|everybody)\s*)?[,:"'\s]*$|^([\w']+\s+){0,4}to(\s+(just|really|please|always|also|even))*\s*$/;

/**
 * A clause that asks Ferni with a speech verb and no subject of its own: "tell me", "so just tell
 * me", "can you tell me", "I'd like you to tell me".
 */
const ASK_LEAD =
  /^((please|just|so|and|ok|okay|um|uh|hey|now|then|well|honestly|seriously|really)\b\s*)*((can|could|would|will) (you|ya)|(i'?d like|i want|i need|we need|i'?d love) you to)?(\s+(please|just))*$/;

/** The caller as subject ("I", "I've been", "we"): speaking to Ferni when the listener is "you". */
const FIRST_PERSON =
  /^(i|i'm|i've|i'd|we|we're|we've)(\s+(just|always|already|really|literally|keep|kept|have|had|been|was|am|do|did))*$/;

/**
 * Someone else's words before the ask, found by shape rather than by word: a speech verb in the
 * same sentence that governs the ask, with a subject of its own. "My boss asks everyone to keep it
 * short", "she keeps telling me to", "my sister said to", "I told him to": telling. "Tell me in
 * one sentence", "I'm driving, so just tell me in one line", "I'm asking you to keep it short",
 * "I want you to keep it short": asks.
 */
function reportedBefore(before: string): boolean {
  const sentence = before.split(/[.!?;]/).pop() ?? '';
  const verb = [...sentence.matchAll(SPEECH)].pop();
  if (verb?.index === undefined) return false;
  const rest = sentence.slice(verb.index + verb[0].length).trim();
  if (!GOVERNS.test(rest) || /\b(but|and|so|because|though|then)\b/.test(rest)) return false;
  // The subject is the clause just before the verb: "i'm driving, so just tell me" leads with "just".
  const subject = (
    sentence
      .slice(0, verb.index)
      .split(/[,:]|\b(?:so|and|but|then|because)\b/)
      .pop() ?? ''
  )
    .replace(/[^\w'\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (FIRST_PERSON.test(subject) && /^you\b/.test(rest)) return false;
  return !ASK_LEAD.test(subject);
}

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
    if (NEGATED.test(before) || TELLING.test(before)) continue;
    if (reportedBefore(before) || SAID_AFTER.test(after)) continue;
    return true;
  }
  return false;
}

/** The reminder line for this turn, or null (flag off or no ask). */
export function shortAskLine(userText: string, env: Env = process.env): string | null {
  return flagOn('SHORT_ASK', env) && asksForShort(userText) ? SHORT_ASK_LINE : null;
}
