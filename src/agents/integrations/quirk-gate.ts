/**
 * Fail-closed playfulness gate for vocal quirks, micro-delights, and callbacks.
 *
 * Uses a pure structural snapshot (`PlayfulGateSnapshot`) compatible with
 * external state events without importing any safety-lane module. Missing,
 * non-baseline, or suppressed state always evaluates to `false`.
 *
 * @module agents/integrations/quirk-gate
 */

export type PlayfulnessLevel = 'quiet' | 'subtle' | 'lively' | 'unfiltered';

export const DEFAULT_PLAYFULNESS_LEVEL: PlayfulnessLevel = 'subtle';

const PLAYFULNESS_RANK: Readonly<Record<PlayfulnessLevel, number>> = {
  quiet: 0,
  subtle: 1,
  lively: 2,
  unfiltered: 3,
};

/**
 * Pure structural gate input. Any state snapshot whose `state` is not strictly
 * `'none'`, or whose suppression flags are true, fails closed.
 */
export interface PlayfulGateSnapshot {
  readonly state?: string;
  readonly suppressPlayfulSounds?: boolean;
  readonly suppressCelebrations?: boolean;
  readonly heavyCallSticky?: boolean;
  readonly sessionPlayfulness?: PlayfulnessLevel;
  readonly audienceScope?: string;
}

export interface QuirkGateOptions {
  /** Require verified solo owner scope (`'solo_verified_owner'`). */
  readonly requireSoloOwner?: boolean;
  /** Minimum session playfulness level required (default allows `'subtle'` and above). */
  readonly minPlayfulness?: Exclude<PlayfulnessLevel, 'quiet'>;
}

const VALID_PLAYFULNESS = new Set<string>(['quiet', 'subtle', 'lively', 'unfiltered']);

function resolvePlayfulness(level: PlayfulnessLevel | undefined): PlayfulnessLevel {
  if (level === undefined) return DEFAULT_PLAYFULNESS_LEVEL;
  return VALID_PLAYFULNESS.has(level) ? level : 'quiet';
}

/**
 * Fail-closed gate for all playful quirks, sounds, and delights.
 *
 * Returns `false` if:
 * - `snapshot` is missing (`null` / `undefined`),
 * - `snapshot.state !== 'none'` (blocks every elevated or unknown state, even when `'unfiltered'`),
 * - `suppressPlayfulSounds === true` or `suppressCelebrations === true`,
 * - `heavyCallSticky === true`,
 * - `sessionPlayfulness === 'quiet'` (or unrecognized),
 * - `opts.requireSoloOwner` is true and `audienceScope !== 'solo_verified_owner'`,
 * - effective playfulness is below `opts.minPlayfulness`.
 */
export function quirksAllowed(
  snapshot: PlayfulGateSnapshot | null | undefined,
  opts: QuirkGateOptions = {}
): boolean {
  if (!snapshot) return false;
  if (snapshot.state !== 'none') return false;
  if (snapshot.suppressPlayfulSounds === true) return false;
  if (snapshot.suppressCelebrations === true) return false;
  if (snapshot.heavyCallSticky === true) return false;

  const level = resolvePlayfulness(snapshot.sessionPlayfulness);
  if (level === 'quiet') return false;

  if (opts.requireSoloOwner === true && snapshot.audienceScope !== 'solo_verified_owner') {
    return false;
  }

  if (opts.minPlayfulness !== undefined) {
    if (PLAYFULNESS_RANK[level] < PLAYFULNESS_RANK[opts.minPlayfulness]) {
      return false;
    }
  }

  return true;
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
