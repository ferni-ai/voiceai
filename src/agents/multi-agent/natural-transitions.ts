/**
 * How a reply gets going, without stock lead-ins (`NATURAL_TRANSITIONS`, off by default).
 *
 * Seth (2026-12-26): "Ferni keep saying 'honestly' and 'actually' over and over again ...
 * same with all the other agents." Two places put those words in his mouth, for every persona:
 * - sonic-micro-disfluency.ts glues a "self-repair" onto the front of a reply every second or
 *   third turn: "I mean, " for Ferni, "actually, " / "wait, actually, " for teammates
 *   (persona-micro-speech-profiles.ts). Nothing is being repaired, so it is a tic, and the word
 *   after it keeps its capital: "I mean, If we're calling him", "I mean, See you later, Sam.",
 *   "Um, Dropping the class". It also stacks on the model's own opener ("Well, I mean,",
 *   "Uh, Tch,"). In the dev nightly of 2026-12-26 (60 calls, 379 replies) 38 replies (10%) carry
 *   that broken-capital signature, and "I mean" ran 8.2 per 100 replies.
 * - human-micro-speech.ts asks for the words outright when LIVING_SONIC_TEXTURE or
 *   HUMAN_MICRO_SPEECH_PROSODY is on: Ferni's voice note names "honestly," beats, and most turns
 *   say a "well, actually," self-repair is welcome. A quoted example gets copied (RESTART_VARIED,
 *   #3071: "I, I think" on one reply in ten).
 *
 * The same nightly also opened 46% of mid-call replies on a canned start ("Oh,", "Yeah,", "Well,",
 * "Um,"). The model alone does it on 35%; the thinking beat adds the rest without knowing how the
 * last replies began.
 *
 * With the flag on: at most one canned start in every START_GAP + 1 replies, whoever adds it, the
 * model or the beat (startDue); a beat only when the caller asked something that takes thought
 * (takesThought); no repair is glued on; a thinking beat ("um", "uh") goes on only when the
 * reply, as it reaches this step, doesn't open with a reaction or lead-in (the opener gate may
 * already have dropped the model's own "Oh,", and the beat can then take its place) and the word after it can lose its
 * capital (or is "I"), never on a goodbye; and the micro-speech notes name no stock word and
 * describe how a sharp friend gets into a reply instead.
 *
 * @module agents/multi-agent/natural-transitions
 */

import { flagOn, type Env } from '../../config/env-flag.js';

export function naturalTransitionsOn(env: Env = process.env): boolean {
  return flagOn('NATURAL_TRANSITIONS', env);
}

/** A reply that already opens with a reaction, filler or lead-in: a beat in front would stack. */
const OPENS_WITH_LEAD_IN =
  /^(?:oh|ah+|aw+|aww+|ugh+|oof|wow|whoa|hmm+|mm+|huh|heh|ha+|haha+|yeah|yep|yes|no|nope|well|so|okay|ok|alright|right|look|listen|wait|man|honestly|actually|i mean|you know|totally|seriously|literally|genuinely|anyway|sure|nice|tch|eek|yikes|god|gosh)\b/i;

/** Plain starts between two canned ones: at most one reply in four opens on a reaction or filler. */
const START_GAP = 3;

/** NATURAL_TRANSITIONS: whether this reply may open on a canned start ("Oh,", "Well,", "Um,"). */
export function startDue(turn: number, lastCannedTurn: number): boolean {
  return turn - lastCannedTurn > START_GAP;
}

const CANNED_START =
  /^(?:oh+|yeah|yep|ugh+|ah+|aw+|wow|whoa|ha+|haha+|heh|h?mm+|uhm|um|uh|well|okay|ok|so|wait|man)(?:\s+(?:man|no|yeah|boy|gosh))?\s*[,.!…-]/i;

/** Whether a reply's opening, past any leading markup, is a canned start. */
export function opensCanned(opening: string): boolean {
  return CANNED_START.test(opening.replace(/^(?:\s|<[^>]*>|\[[^\]]*\])+/, ''));
}

/** "Yeah," to a question is the answer, not a tic: it is never dropped. */
export function answersCaller(word: string, callerWords: string): boolean {
  return /^(?:yeah|yep|okay)$/i.test(word) && callerWords.includes('?');
}

/** Said without thinking: a plain yes or "I'm here" ("You got it", "Let's do it"). */
const NEEDS_NO_THOUGHT =
  /^(?:you got it|let['’]?s|of course|on it|done|here (?:you go|it is|we go)|no problem|I['’]m (?:here|right here|listening|sorry)|I hear you|I['’]ll (?:get|bring)|that(?:['’]?s| is) (?:ok|okay|alright|completely|totally))\b/i;
const INTRODUCES = /^I['’]m [A-Z]/;

/**
 * NATURAL_TRANSITIONS: people say "um" while they look for an answer, not to comfort someone or
 * agree: "Um, that's a heavy weight to carry" sounds unsure of its own sympathy (nightly replay,
 * 2026-12-26). So a beat needs a question from the caller and a reply that takes some thought.
 */
export function takesThought(callerWords: string, opening: string): boolean {
  const said = opening.trimStart();
  return callerWords.includes('?') && !INTRODUCES.test(said) && !NEEDS_NO_THOUGHT.test(said);
}

/** A goodbye anywhere in the opening: a thinking beat before "See you later" sounds lost. */
const GOODBYE_OPENING =
  /\b(?:bye|good ?night|see (?:you|ya)|talk (?:to you )?(?:soon|later|tomorrow)|take care|have a (?:good|great|nice|lovely)|catch you|gotta go|got to go)\b/i;

/** "I", "I'm", "I'll", "I'd", "I've" stay capitalised after "Um, ". */
const FIRST_PERSON = /^I(?:['’](?:m|ll|d|ve))?\b/;

/**
 * Words that start a sentence and read the same in lower case after "Um, ": pronouns,
 * determiners, light verbs and connectives, never a name or a title.
 */
const LOWERS_CLEANLY =
  /^(?:that|this|these|those|it|its|it['’]s|she|he|they|we|you|your|you['’](?:re|ve|ll|d)|the|a|an|my|our|their|his|her|there|here|what|how|why|when|where|which|who|if|maybe|probably|just|not|nothing|something|some|every|each|one|two|three|sounds|feels|looks|seems|depends|kind|sort|pretty|kinda|definitely|let['’]s|let|give|try|go|don['’]t|didn['’]t|can['’]t|being|having|getting|doing|making|taking|trying)\b/i;

/**
 * NATURAL_TRANSITIONS: whether a thinking beat may go in front of `opening` (the first words of
 * a reply), and the text to follow it when it may: the opening with its first word lower-cased
 * unless that word is "I". Null when the beat would stack on a lead-in, sit before a goodbye,
 * or leave a capital mid-sentence ("Um, Dropping the class").
 */
export function continuationAfterBeat(opening: string): string | null {
  const trimmed = opening.trimStart();
  if (!trimmed || OPENS_WITH_LEAD_IN.test(trimmed) || GOODBYE_OPENING.test(trimmed)) return null;
  if (FIRST_PERSON.test(trimmed)) return trimmed;
  if (!LOWERS_CLEANLY.test(trimmed)) return null;
  return trimmed.charAt(0).toLowerCase() + trimmed.slice(1);
}

/**
 * NATURAL_TRANSITIONS: the transition note added to the micro-speech cue. It names no stock word,
 * since a quoted example is what gets copied.
 */
const TRANSITION_CUE =
  'Get into your reply the way a sharp friend does: pick up the exact thing they just said (a word of theirs, a detail, the feeling under it) and go from there, or just say your take. Never warm up with a stock lead-in or a filler word, and never reuse a lead-in you have already said on this call.';

/** NATURAL_TRANSITIONS: Ferni's voice note without the quoted beats it used to ask for. */
export const FERNI_TEXTURE_NO_STOCK =
  'warm, wry close friend — relaxed spoken cadence, dry humor, never clinical';

/** NATURAL_TRANSITIONS: the micro-texture's beat line, with no repair phrase to copy. */
export function transitionBeat(allowHesitation: boolean): string {
  return allowHesitation
    ? `Where you would really stop to find a word, one brief "uh" or "um" with plain commas (never em-dashes). ${TRANSITION_CUE}`
    : `Keep phrasing natural and spoken, with plain commas (never em-dashes). ${TRANSITION_CUE}`;
}
