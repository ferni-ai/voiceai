/**
 * Fail-closed playfulness gate for vocal quirks, micro-delights, and callbacks.
 *
 * Uses a pure structural snapshot (`PlayfulGateSnapshot`) compatible with
 * external state events without importing any safety-lane module. Missing,
 * non-baseline, or suppressed state always evaluates to `false`.
 *
 * @module agents/integrations/quirk-gate
 */

import { quirksAllowed, type PlayfulGateSnapshot } from '../../utils/playful-gate.js';

export { quirksAllowed, type PlayfulGateSnapshot };

export type PlayfulnessLevel = 'quiet' | 'subtle' | 'lively' | 'unfiltered';

export const DEFAULT_PLAYFULNESS_LEVEL: PlayfulnessLevel = 'subtle';

export interface QuirkGateOptions {
  /** Require verified solo owner scope (`'solo_verified_owner'`). */
  readonly requireSoloOwner?: boolean;
  /** Minimum session playfulness level required (default allows `'subtle'` and above). */
  readonly minPlayfulness?: Exclude<PlayfulnessLevel, 'quiet'>;
}

/**
 * Explicit caller requests to dial playfulness down for the rest of the call.
 * Matches only ordinary phrasing for tone preference; returns `'quiet'` or `null`.
 */
const QUIET_OVERRIDE_PATTERNS: readonly RegExp[] = [
  /\bserious\s+mode(?:\s+today)?\b/i,
  /\b(?:let'?s\s+)?(?:be|stay|keep\s+it)\s+serious(?:\s+today)?\b/i,
  /\bkeep\s+(?:it|things)\s+(?:straightforward|straight|business|professional)\b/i,
  /\bno\s+jokes?(?:\s+today|\s+please|\s+right\s+now)?\b/i,
  /\b(?:don'?t|do\s+not|stop)\s+jok(?:e|ing)\b/i,
  /\b(?:skip|cut|drop)\s+the\s+jokes?\b/i,
  /\bnot\s+in\s+the\s+mood\s+for\s+(?:jokes?|banter|playfulness)\b/i,
  /\b(?:strictly|all)\s+business(?:\s+today)?\b/i,
  /\bplay\s+it\s+straight\b/i,
];

/**
 * Detects a caller's spoken request to pin the session to `'quiet'` mode.
 * Returns `'quiet'` on a match, or `null` otherwise.
 */
export function detectSpokenPlayfulnessOverride(
  utterance: string | null | undefined
): PlayfulnessLevel | null {
  if (!utterance) return null;
  const trimmed = utterance.trim();
  if (!trimmed) return null;
  for (const pattern of QUIET_OVERRIDE_PATTERNS) {
    if (pattern.test(trimmed)) return 'quiet';
  }
  return null;
}

/**
 * Returns a new snapshot pinned to `'quiet'` when `utterance` triggers a spoken
 * quiet override; otherwise returns `snapshot` unchanged.
 */
export function applySpokenPlayfulnessOverride(
  snapshot: PlayfulGateSnapshot,
  utterance: string | null | undefined
): PlayfulGateSnapshot {
  const override = detectSpokenPlayfulnessOverride(utterance);
  if (override === null) return snapshot;
  return { ...snapshot, sessionPlayfulness: override };
}
