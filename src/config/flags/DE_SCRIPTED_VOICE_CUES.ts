import type { FlagSpec } from '../flag-spec.js';

/**
 * Replaces verbatim stock example quotes in per-turn voice cues (pause-request,
 * correction-repair, turn-extras), and in full mode gives meaningful silence the
 * character-mode silence note instead of a hardcoded spoken fallback line.
 * Off by default until verified on dev voice evals (#6065).
 */
export const DE_SCRIPTED_VOICE_CUES = {
  default: 'off',
  owner: 'voice',
  kind: 'experiment',
  expires: '2027-03-22',
  issue: '#6065',
} as const satisfies FlagSpec;
