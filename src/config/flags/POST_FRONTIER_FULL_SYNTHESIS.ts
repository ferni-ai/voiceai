import type { FlagSpec } from '../flag-spec.js';

// On: enables POST /api/ambient-mode/scm/post-frontier/avoidance-voids for null-calibrated H0/H2 3D avoidance-cavity void detection. Off: returns false with byte-identical off behavior.
export const POST_FRONTIER_FULL_SYNTHESIS = {
  default: 'off',
  owner: 'intelligence',
  kind: 'experiment',
  expires: '2027-06-01',
  issue: '#5487',
  context:
    'Post-Frontier P5: null-calibrated H0/H2 3D avoidance-cavity void detector with leave-one-out local nearest-neighbor null model and Bonferroni correction.',
} as const satisfies FlagSpec;
