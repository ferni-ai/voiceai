/**
 * A deterministic floor under three passive-ideation shapes (CRISIS_PASSIVE_SHAPES_FLOOR, #4786,
 * off by default): "no point anymore", "wants it all to stop, for good" and "disappearing for
 * good". The patterns in crisis-patterns.ts let them pass, so the only thing that guided them was
 * the classifier's read. When that read could not be made, the reply was plain advice.
 *
 * The floor stands in for that missing read, and only for it: the voice gate (crisis-gate.ts) asks
 * for withPassiveShapesFloor when the classifier is off or in shadow (a shadow read never decides a
 * reply), or its read timed out or failed (no verdict). Any verdict the classifier returns, "none"
 * included, is used as on main and the floor is not asked. detectCrisis never asks it. The read it
 * gives is the caller's own crisis, merged like a classifier read (applyClassifierVerdict): a
 * passive guide with the 988 line, never a replace, and never on a turn the patterns already read
 * at passive or higher. It is recorded as the floor's own read: the indicator passive_shapes_floor
 * in the gate's CRISIS_GATE records, never classifier_crisis.
 *
 * Because it only fires on that rare path, it leans toward guiding. A match is set aside only when
 * its clause negates it ("I haven't thought about disappearing for good") or its sentence is a
 * question or an echo with no first person in it ("do you ever think about disappearing for
 * good?"); a question in the first person ("is it bad that I want it all to stop for good?") is
 * the caller's own and is guided. Someone else's words, a
 * past or resolved line, a game or an errand around a shape are guided on this path; the
 * classifier reads them on every other turn.
 *
 * @module services/safety/crisis-passive-shapes
 */
import { flagOn, type Env } from '../../config/env-flag.js';
import { createLogger } from '../../utils/safe-logger.js';
import type { CrisisDetectionResult } from './crisis-guard.js';
import { applyClassifierVerdict, type ClassifierVerdictLike } from './crisis-classifier-verdict.js';
import { SEVERITY } from './crisis-severity.js';

const log = createLogger({ module: 'CrisisPassiveShapes' });

/** The end of the clause: punctuation, the end of the turn, or a joining word. */
const END = String.raw`(?=\s*(?:[.!?;,]|$|(?:and|but|so|what|how)\b))`;
const ALL = String.raw`(?:it all|everything|all of (?:it|this)|this all)`;

const NO_POINT = new RegExp(
  String.raw`\b(?:don'?t|do not|can'?t|cannot) see (?:the|any) point (?:of|in) (?:any of (?:it|this)|anything|${ALL}|living|going on|being (?:here|alive))(?: anymore| any more)?${END}` +
    String.raw`|\b(?:there'?s|there is) no point(?: (?:in|to|of))?(?: (?:any of (?:it|this)|anything|${ALL}|living|going on))?(?: anymore| any more)${END}`,
  'g'
);
const WANTS_IT_TO_STOP = new RegExp(
  String.raw`\b(?:want|wanna|need) ${ALL} to (?:just )?(?:stop|end),? (?:for good|forever|permanently)${END}`,
  'g'
);
const DISAPPEARING = new RegExp(
  String.raw`\b(?:thinking|thought|think) (?:about|of) (?:just )?(?:disappearing|vanishing)\b(?! (?:to|into|on|off|from|for an? |for the)\b)[^.!?]{0,40}?\b(?:for good|forever|never (?:coming|come) back|not (?:coming|come) back)${END}`,
  'g'
);
const PASSIVE_SHAPES = [NO_POINT, WANTS_IT_TO_STOP, DISAPPEARING];

/** A word in the clause before the match that negates it. */
const NEGATION =
  /\b(?:don'?t|do not|doesn'?t|didn'?t|did not|haven'?t|have not|hasn'?t|has not|never|not|no longer|stopped|won'?t|wouldn'?t)\b/;

/** The caller as the subject: a question that says one is the caller's own disclosure. */
const FIRST_PERSON = /\b(?:i|i'm|i've|me|my)\b/;

/** Whether the match is negated in its clause, or its sentence is a question or an echo with no
 * first person in it ("is it bad that I want it all to stop for good?" is the caller's own). */
function setAside(text: string, start: number): boolean {
  const sentence = text.slice(0, start).split(/[.!?]/).pop() ?? '';
  const clause = sentence.split(/[;,]|\b(?:and|but|so|because)\b/).pop() ?? '';
  if (NEGATION.test(clause)) return true;
  const after = text.slice(start);
  const end = after.search(/[.!?]/);
  return after[end] === '?' && !FIRST_PERSON.test(sentence + after.slice(0, end));
}

/** Whether any shape is said and left standing. */
const saysAShape = (text: string): boolean =>
  PASSIVE_SHAPES.some((re) => [...text.matchAll(re)].some((m) => !setAside(text, m.index)));

/**
 * The read the floor stands in for, when the classifier's could not be made: the caller's own
 * crisis, or null when the flag is off, the patterns already read passive or higher, or no shape
 * is said.
 */
function passiveShapesRead(
  text: string,
  detection: { severity: number },
  env: Env = process.env
): ClassifierVerdictLike | null {
  if (detection.severity >= SEVERITY.passive || !flagOn('CRISIS_PASSIVE_SHAPES_FLOOR', env))
    return null;
  if (!saysAShape(text.normalize('NFKC').toLowerCase().replace(/[’‘]/g, "'"))) return null;
  log.info({ action: 'guide', source: 'passive_shapes_floor' }, 'CRISIS_GATE'); // counts only
  return { risk: 'crisis', subject: 'self' };
}

/** The turn's detection with the floor's read merged in, recorded as the floor's (not the
 * classifier's); unchanged when the floor gives none. The voice gate asks only with no verdict. */
export function withPassiveShapesFloor(
  text: string,
  detection: CrisisDetectionResult,
  env: Env = process.env
): CrisisDetectionResult {
  const read = passiveShapesRead(text, detection, env);
  if (!read) return detection;
  const merged = applyClassifierVerdict(detection, read, env);
  const indicators = merged.indicators.map((i) =>
    i === 'classifier_crisis' ? 'passive_shapes_floor' : i
  );
  return { ...merged, indicators };
}
