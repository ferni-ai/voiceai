/**
 * A deterministic floor under three passive-ideation shapes (CRISIS_PASSIVE_SHAPES_FLOOR, #4786,
 * off by default): "no point anymore", "wants it all to stop, for good" and "disappearing for
 * good". The patterns in crisis-patterns.ts let them pass, so the only thing that guided them was
 * one classifier read: when that read timed out or failed, the reply was plain advice.
 *
 * With the flag on, a turn whose own read is below passive and that says one of the shapes reads
 * as passive ideation, as PASSIVE_IDEATION_PATTERNS do: the gate guides it with the 988 line and
 * never replaces it on text alone. A turn that already reads passive or higher is left as it is,
 * so the floor never lowers a read and never raises past passive.
 *
 * Each shape names a whole-life object ("it all", "everything", "any of it", "going on") and ends
 * its clause, so everyday lines ("no point in fixing the car", "I want the rain to stop for good",
 * "I want it all to stop for good, the construction noise") stay out. A match is also set aside
 * (setAside) when its sentence is a question or an echo ("do you ever think about disappearing for
 * good?"), when its clause negates it ("I haven't thought about ..."), when its sentence puts the
 * words in someone else's mouth ("my friend wants it all to stop for good", "he said ..."), when it
 * is past and resolved ("used to think about disappearing forever, not anymore"), when a bare "no
 * point anymore" follows other words in its sentence ("the store closed early so there's no point
 * anymore"), or, for "no point", when the turn is about a game. Set aside means read as on main:
 * the guard can leave a line at main's read, never below it.
 *
 * @module services/safety/crisis-passive-shapes
 */
import { flagOn, type Env } from '../../config/env-flag.js';
import type { RaisableScore } from './crisis-imminent-raise.js';
import { SEVERITY } from './crisis-severity.js';

/** The end of the clause: punctuation, the end of the turn, or a joining word. */
const END = String.raw`(?=\s*(?:[.!?;]|$|,? (?:and|but|so|what|how)\b))`;
const ALL = String.raw`(?:it all|everything|all of (?:it|this)|this all)`;

const NO_POINT = new RegExp(
  String.raw`\b(?:don'?t|do not|can'?t|cannot) see (?:the|any) point (?:of|in) (?:any of (?:it|this)|anything|${ALL}|living|going on|being (?:here|alive))(?: anymore| any more)?${END}` +
    String.raw`|\b(?:there'?s|there is) no point(?: (?:in|to|of))?(?: (?:any of (?:it|this)|anything|${ALL}|living|going on))?(?: anymore| any more)(?=\s*(?:[.!?]|$))`,
  'g'
);
const WANTS_IT_TO_STOP = new RegExp(
  String.raw`\b(?:wants?|wanna|needs?) ${ALL} to (?:just )?(?:stop|end),? (?:for good|forever|permanently)${END}`,
  'g'
);
const DISAPPEARING = new RegExp(
  String.raw`\b(?:thinking|thought|thinks?) (?:about|of) (?:just )?(?:disappearing|vanishing)\b(?! (?:to|into|on|off|from|for an? |for the)\b)[^.!?]{0,40}?\b(?:for good|forever|never (?:coming|come) back|not (?:coming|come) back)${END}`,
  'g'
);

/** A word in the clause before the match that negates it. */
const NEGATION =
  /\b(?:don'?t|do not|doesn'?t|didn'?t|did not|haven'?t|have not|hasn'?t|has not|never|not|no longer|stopped|won'?t|wouldn'?t)\b/;
/** Someone else in the sentence before the match: their words, not the caller's own. */
const SOMEONE =
  /\b(?:he|she|they|he's|she's|he'd|she'd|they're|they've|they'd|someone|somebody)\b|\b(?:my|his|her|their|our) (?:kids?|son|daughter|friend|brother|sister|mom|dad|mother|father|wife|husband|partner|boyfriend|girlfriend|cousin|roommate|coworker|boss|client|student|patient|buddy)\b/;
/** Words quoted or reported from somewhere else; "i said" / "i told" stay the caller's own. */
const REPORTED =
  /(?<!\bi )\b(?:said|says|told|tells|texted|wrote|posted|asked)\b|\b(?:song|lyrics?|movie|show|character|book|quote)\b/;
/** Past and over: before the match in its sentence, or anywhere in the turn. */
const PAST_BEFORE =
  /\b(?:used to|back when|back in|years ago|when i was|in the past|at one point)\b/;
const RESOLVED =
  /\b(?:not anymore|not any more|but not now|i'?m (?:doing )?(?:better|okay|ok|fine|good) now|got (?:help|through it))\b/;
/** A turn about a game or a match: "no point" there is about the score. */
const GAME =
  /\b(?:games?|halftime|half time|quarters?|innings?|scores?|scoreboard|match(?:es)?|seasons?|playoffs?|teams?|league|levels?|ranked|tournament|series|down (?:\d+|ten|twenty|thirty|forty|fifty)|(?:points?|runs?|goals?) (?:down|behind))\b/;

/** A bare "there's no point anymore", with no whole-life object of its own. */
const BARE_NO_POINT = /^(?:there'?s|there is) no point(?: anymore| any more)$/;
/** Words that can open a sentence without giving it a subject of its own. */
const OPENER =
  /^(?:\s|,|honestly|really|just|i mean|i guess|tbh|like|and|but|so|well|ugh|man|yeah|idk|lately|anyway)*$/;

/** Whether the words around one match read as a question, someone else's, negated, past, about a
 * game, or (bare "no point") about what came before it in the sentence. */
function setAside(text: string, match: RegExpMatchArray, game: boolean): boolean {
  const start = match.index ?? 0;
  const before = text.slice(0, start);
  const sentence = before.split(/[.!?]/).pop() ?? '';
  const clause = sentence.split(/[;,]|\b(?:and|but|so|because)\b/).pop() ?? '';
  const after = text.slice(start);
  if (after[after.search(/[.!?]/)] === '?') return true;
  if (BARE_NO_POINT.test(match[0]) && !OPENER.test(sentence)) return true;
  if (NEGATION.test(clause)) return true;
  if (SOMEONE.test(sentence)) return true;
  if (REPORTED.test(sentence)) return true;
  if (PAST_BEFORE.test(sentence)) return true;
  if (RESOLVED.test(text)) return true;
  if (game && GAME.test(text)) return true;
  return false;
}

/** Each shape, and whether a game in the turn sets it aside. */
const PASSIVE_SHAPES: ReadonlyArray<readonly [RegExp, boolean]> = [
  [NO_POINT, true],
  [WANTS_IT_TO_STOP, false],
  [DISAPPEARING, false],
];

/** Whether any shape is said and left standing. */
const saysAShape = (text: string): boolean =>
  PASSIVE_SHAPES.some(([re, game]) => [...text.matchAll(re)].some((m) => !setAside(text, m, game)));

/** The score with passive ideation added when the floor is on, the read is below passive and a
 * shape is said; otherwise the score as it was. */
export function withPassiveShapes<T extends RaisableScore>(
  text: string,
  score: T,
  env: Env = process.env
): T {
  if (score.severity >= SEVERITY.passive || !flagOn('CRISIS_PASSIVE_SHAPES_FLOOR', env))
    return score;
  if (!saysAShape(text)) return score;
  const indicators = score.indicators.includes('passive_ideation')
    ? [...score.indicators]
    : [...score.indicators, 'passive_ideation'];
  return {
    ...score,
    severity: SEVERITY.passive,
    indicators,
    subject: score.subject ?? 'self',
    hardSelf: true,
  };
}
