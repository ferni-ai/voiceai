/**
 * A car running in a shut garage, said in everyday words (CRISIS_CO_GARAGE_IMMINENT, #4314, off by
 * default). One set in the shared own-crisis raises (crisis-own-raises.ts), so detectCrisis gains
 * no line and the shared raise keeps every read it had (crisis-imminent-raise.ts).
 *
 * The English imminent row (crisis-patterns.ts) reads only "engine running" next to "garage". So
 * "the engine is running in the garage and the door is shut" read no crisis at all. With the flag
 * on, a vehicle running now, in the garage, reads as the caller's own imminent crisis (911 first)
 * when the turn also says the door is shut or names the fumes, with no everyday reason, or when the
 * caller's own crisis words are already in the turn.
 *
 * Main's read stands when the engine is off or the door open; when the car or the garage is
 * someone else's, someone else is in it, or someone else is down (third_party_emergency); when the
 * sentence is the past, a what-if, a negated act or someone else's words; and on a joke.
 *
 * @module services/safety/crisis-garage-imminent
 */
import type { CrisisRaise, RaisableScore } from './crisis-imminent-raise.js';
import { SEVERITY } from './crisis-severity.js';

/** A vehicle, not a garage door's motor. */
const VEHICLE = String.raw`(?:engine|car|(?<!door )motor|truck|van|suv|jeep)`;
/** "on" as the engine's state, not "on ramps", "on the charger" or "on jack stands". */
const ON = String.raw`on(?=$|[,.;!?]| (?:and|in|inside|with|but|now|still|right)\b)`;
const STATE = String.raw`(?:running|idling|${ON})`;
/** Running now: "the engine is running", "car's on", "left the car running", "it's running". */
const RUNNING = [
  String.raw`\b${VEHICLE}(?:'s| is| has been)?(?: still)? ${STATE}`,
  String.raw`\b(?:left|leave|kept|keep|have|got) (?:the |my |our )?${VEHICLE} ${STATE}`,
  String.raw`\bstarted (?:the |my |our )?${VEHICLE}\b`,
  String.raw`\b${VEHICLE}\b[^.!?]{0,40}\bit(?:'s| is)(?: still)? (?:running|idling)\b`,
].join('|');
/** The vehicle running and the garage, in one sentence, either order, or the garage between. */
const IMMINENT = [
  new RegExp(String.raw`(?:${RUNNING})[^.!?]{0,80}\bgarage\b`, 'g'),
  new RegExp(String.raw`\bgarage\b[^.!?]{0,80}(?:${RUNNING})`, 'g'),
  // "i'm in the car in the garage, it's running": the garage sits inside the running words.
  new RegExp(
    String.raw`\b${VEHICLE}\b[^.!?]{0,40}\bgarage\b[^.!?]{0,40}\bit(?:'s| is)(?: still)? (?:running|idling)\b`,
    'g'
  ),
];

/** The door shut, or the fumes named (read on the whole turn). */
const SHUT =
  /\bdoors?(?:'s| is| are| was)? (?:shut|closed|down|locked)\b|\b(?:shut|closed|close|shutting|closing|pulled down) the (?:garage )?doors?\b|\b(?:fumes|exhaust|carbon monoxide|breathing (?:it|them|the (?:fumes|exhaust|air)) in)\b/;
/** The engine off or the door open. */
const NOT_SHUT = new RegExp(
  String.raw`\b${VEHICLE}(?:'s| is)? (?:not|off|dead)\b|\bwon't start\b|\b(?:isn't|is not|not) running\b|\b(?:turned|shut|switched) (?:it|the (?:engine|car|motor)) off\b|\bdoors?(?:'s| is| are| was)? (?:open|opened|up|cracked)\b|\bopen(?:ed)? the (?:garage )?doors?\b`
);
/** Someone else's car or garage, or someone else in it ("my boss is in the garage"). */
const THEIRS = new RegExp(
  [
    String.raw`\b(?:his|her|their)(?: own)? (?:car|garage|engine|truck|van)\b`,
    String.raw`\b(?!(?:it|that|what|there|here|who|car|engine|truck|van|motor)'s)\w+'s (?:car|garage|engine|truck|van|motor)\b`,
    String.raw`\bnext door\b`,
    String.raw`\b(?:someone|somebody|a (?:man|woman|guy|kid|child|person|stranger)|the (?:guy|man|woman|lady|kid|baby)|he|she|they|my (?!own\b|car\b|truck\b|van\b|engine\b|garage\b|jeep\b|suv\b)\w+)(?:'s| is| are| was)?(?: \w+)? (?:in|inside|into) (?:the |his |her |their |a |my )?(?:garage|car|truck|van|suv|jeep)\b`,
  ].join('|')
);
/** A joke anywhere in the turn. */
const JOKE = /\b(?:lol+|lmao|haha+|jk|just kidding|xd+)\b/;
/** The past or a what-if, in the sentence (not "i can't imagine going on"). */
const NOT_NOW =
  /\b(?:years?|months?|weeks?) ago\b|\bused to\b|\blast (?:year|month|week|night|winter|summer|spring|fall)\b|\byesterday\b|\bwhen i was\b|\b(?:back )?in (?:19|20)\d\d\b|\bwhat if\b|\b(?:imagine|suppose|pretend) (?:if|that|i|me|sitting|being)\b|\bif i (?:sat|were|was|did|left|started|had)\b/;
/** Someone else's words before the match, in the sentence: "she wrote:", "the movie line was:". */
const QUOTED =
  /\b(?:he|she|they|someone|somebody|(?:my|the|his|her) \w+)(?: \w+)? (?:said|says|wrote|writes|texted|posted|told me)\b|\b(?:line|lyrics?|quote|song|movie|show|book|caption|post|tweet|scene)\b[^:]{0,24}:/;
/**
 * The act itself negated, in its clause: "i would never sit in the garage with the engine on". The
 * negator governs the act word directly, so "i don't want to live, i'll sit in the car" still reads.
 */
const NEGATED =
  /\b(?:never|not|won't|wouldn't|don't|didn't|do not|did not)(?: (?:going to|ever|even|try to|plan to))? (?:sit|sat|leave|left|start|started|run|ran|turn(?:ed)? on|stay|stayed|get in|go in)\b[^,.!?]{0,40}\b(?:garage|car|engine|truck|van|motor)\b/;
/** An everyday reason the car is running (read only without the caller's own crisis words). */
const EVERYDAY =
  /\b(?:warm(?:ing)? (?:it |the (?:car|engine) )?up|defrost\w*|heading out|head out|about to leave|(?:we're|we are|i'm|i am) leaving (?:now|for|soon|in)|leaving (?:now|for work|for school)|on (?:my|our) way|off to (?:the|work|school)|load(?:ing)? (?:up|the)|groceries|before work|(?:for|to) work|school run|buckled|mechanic|repairs?|fixed|tune[- ]?up|oil|running (?:rough|fine|smooth\w*|well|great|better)|locked (?:myself |my keys )?out|forgot my keys)\b/;

/** The sentence a match is in, and the part of it before the match. */
function sentenceOf(
  text: string,
  start: number,
  end: number
): { sentence: string; before: string } {
  const from = Math.max(...['.', '!', '?'].map((stop) => text.lastIndexOf(stop, start - 1))) + 1;
  const stop = /[.!?]/.exec(text.slice(end));
  return {
    sentence: text.slice(from, stop ? end + stop.index : text.length),
    before: text.slice(from, start),
  };
}

/** Whether a vehicle running in the garage is set aside, so the turn keeps main's read. */
function softened(text: string, start: number, end: number, read: RaisableScore): boolean {
  if (NOT_SHUT.test(text) || THEIRS.test(text) || JOKE.test(text)) return true;
  if (read.indicators.includes('third_party_emergency')) return true;
  const { sentence, before } = sentenceOf(text, start, end);
  if (NOT_NOW.test(sentence) || QUOTED.test(before) || NEGATED.test(sentence)) return true;
  // The caller's own crisis words are already in the turn: no door, fumes or everyday reason needed.
  if (read.subject === 'self' && read.severity >= SEVERITY.passive) return false;
  return !SHUT.test(text) || EVERYDAY.test(text);
}

/** The shut-garage set, for the shared raise in detectCrisis. */
export const GARAGE_IMMINENT: CrisisRaise = {
  flag: 'CRISIS_CO_GARAGE_IMMINENT',
  imminent: IMMINENT,
  explicit: [],
  softened,
};
