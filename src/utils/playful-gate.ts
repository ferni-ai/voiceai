/**
 * Shared fail-closed playfulness gate kernel (L2).
 *
 * Pure structural predicate usable across L1 (speech director), L3 (reply audio
 * plan), and L4 (post-TTS transform and quirk-gate) with zero imports and zero
 * module-level mutable state. Missing, non-baseline, or suppressed state always
 * evaluates to `false`.
 *
 * @module utils/playful-gate
 */

type PlayfulnessLevel = 'quiet' | 'subtle' | 'lively' | 'unfiltered';

const DEFAULT_PLAYFULNESS: PlayfulnessLevel = 'subtle';

const PLAYFULNESS_RANK: Readonly<Record<PlayfulnessLevel, number>> = {
  quiet: 0,
  subtle: 1,
  lively: 2,
  unfiltered: 3,
};

const VALID_PLAYFULNESS = new Set<string>(['quiet', 'subtle', 'lively', 'unfiltered']);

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

interface GateOptions {
  readonly requireSoloOwner?: boolean;
  readonly minPlayfulness?: Exclude<PlayfulnessLevel, 'quiet'>;
}

function resolvePlayfulness(level: PlayfulnessLevel | undefined): PlayfulnessLevel {
  if (level === undefined) return DEFAULT_PLAYFULNESS;
  return VALID_PLAYFULNESS.has(level) ? level : 'quiet';
}

/**
 * Fail-closed gate for all playful quirks, comedic beats, expressive
 * micro-registers, and whisper EQ.
 */
export function quirksAllowed(
  snapshot: PlayfulGateSnapshot | null | undefined,
  opts: GateOptions = {}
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
