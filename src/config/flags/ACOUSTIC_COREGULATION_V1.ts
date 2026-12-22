import type { FlagSpec } from '../flag-spec.js';

/**
 * Baseline-relative acoustic-prosodic co-regulation (turn-1 tempo entrainment
 * followed by gentle multi-turn down-regulation) and affect-aware dynamic
 * turn-taking patience in Multimodal EOT.
 * Off by default until verified on dev voice evals (#6091).
 */
export const ACOUSTIC_COREGULATION_V1 = {
  default: 'off',
  owner: 'voice',
  kind: 'experiment',
  expires: '2027-03-22',
  issue: '#6091',
} as const satisfies FlagSpec;
