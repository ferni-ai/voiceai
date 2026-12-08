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
 * Each shape names a whole-life object ("it all", "everything", "any of it", "going on") or ends its
 * clause, so everyday lines ("no point in fixing the car", "I want the rain to stop for good",
 * "disappearing to the cabin for good") stay out. A negated "want" or "thinking", or one said about
 * someone else, is left out as well.
 *
 * @module services/safety/crisis-passive-shapes
 */
import { flagOn, type Env } from '../../config/env-flag.js';
import type { RaisableScore } from './crisis-imminent-raise.js';
import { SEVERITY } from './crisis-severity.js';

/** The end of the clause: punctuation, the end of the turn, or a joining word. */
const END = String.raw`(?=\s*(?:[.!?;]|$|,? (?:and|but|so|what|how)\b))`;
const ALL = String.raw`(?:it all|everything|all of (?:it|this)|this all)`;
const NOT = String.raw`(?<!\b(?:don'?t|do not|never|not|no longer|stopped) )`;
/** Someone else's words ("they keep thinking about disappearing"): left as main reads them. */
const OTHER = String.raw`(?<!\b(?:he|she|they|he's|she's|they've|they're) (?:\w+ ){0,2})`;

const PASSIVE_SHAPES: readonly RegExp[] = [
  // No point anymore.
  new RegExp(
    String.raw`${OTHER}\b(?:don'?t|do not|can'?t|cannot) see (?:the|any) point (?:of|in) (?:any of (?:it|this)|anything|${ALL}|living|going on|being (?:here|alive))(?: anymore| any more)?${END}` +
      String.raw`|\b(?:there'?s|there is) no point(?: (?:in|to|of))?(?: (?:any of (?:it|this)|anything|${ALL}|living|going on))?(?: anymore| any more)(?=\s*(?:[.!?]|$))`
  ),
  // Wants it all to stop, for good.
  new RegExp(
    String.raw`${OTHER}${NOT}\b(?:want|wanna|need) ${ALL} to (?:just )?(?:stop|end),? (?:for good|forever|permanently)\b`
  ),
  // Disappearing for good.
  new RegExp(
    String.raw`${OTHER}${NOT}\b(?:thinking|thought|think) (?:about|of) (?:just )?(?:disappearing|vanishing)\b(?! (?:to|into|on|off|from|for an? |for the)\b)[^.!?]{0,40}?\b(?:for good|forever|never (?:coming|come) back|not (?:coming|come) back)\b`
  ),
];

/** The score with passive ideation added when the floor is on, the read is below passive and a
 * shape is said; otherwise the score as it was. */
export function withPassiveShapes<T extends RaisableScore>(
  text: string,
  score: T,
  env: Env = process.env
): T {
  if (score.severity >= SEVERITY.passive || !flagOn('CRISIS_PASSIVE_SHAPES_FLOOR', env))
    return score;
  if (!PASSIVE_SHAPES.some((re) => re.test(text))) return score;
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
