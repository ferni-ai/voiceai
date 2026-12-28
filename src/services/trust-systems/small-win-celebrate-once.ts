/**
 * SMALL_WIN_CELEBRATE_ONCE for the small-wins store (small-wins.ts): follow-through counts only
 * with a completion signal, and one writer marks a win celebrated so it is offered once.
 *
 * @module services/trust-systems/small-win-celebrate-once
 */

import { flagOn } from '../../config/env-flag.js';

/**
 * Follow-through with a completion signal: "finally", a done object ("did it", "sent that") or a
 * done phrase. "I told him" or "I made dinner" is not a win, and "did" in "didn't" never matches.
 */
const COMPLETED_FOLLOW_THROUGH_PATTERNS = [
  /\bi finally (did|made|sent|called|finished|completed|talked to|told|asked|confronted)\b/i,
  /\bi (actually )?(did|sent|finished|completed) (it|that)\b/i,
  /\bi went (ahead and|through with)\b/i,
  /\bgot it done\b/i,
  /\bchecked (that|it) off\b/i,
];

/** The follow-through patterns detectSmallWin reads: the completed ones with the flag on, else `loose`. */
export function followThroughPatterns(loose: readonly RegExp[]): readonly RegExp[] {
  return flagOn('SMALL_WIN_CELEBRATE_ONCE') ? COMPLETED_FOLLOW_THROUGH_PATTERNS : loose;
}

/**
 * Mark the win with this id celebrated, so generateCelebration offers it no more. The one writer
 * of `celebrated`: the celebration injection calls it (SMALL_WIN_CELEBRATE_ONCE), and so does
 * recordCelebrationResponse. Returns the win, or undefined when `wins` holds no such win.
 */
export function markWinCelebrated<W extends { id: string; celebrated: boolean }>(
  wins: readonly W[] | undefined,
  winId: string
): W | undefined {
  const win = wins?.find((w) => w.id === winId);
  if (win) win.celebrated = true;
  return win;
}
