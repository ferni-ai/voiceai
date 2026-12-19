import type { FlagSpec } from '../flag-spec.js';

// On: enables Post-Frontier P5 deep synthesis endpoints (H0/H2 avoidance voids, calibrated Level-k rehearsal, online k_i akrasia profiler, conformalized SCM + 3-day experiments, longitudinal human-growth tracker). Off: endpoints return false with byte-identical off behavior.
export const POST_FRONTIER_FULL_SYNTHESIS = {
  default: 'off',
  owner: 'intelligence',
  kind: 'experiment',
  expires: '2027-06-30',
  issue: '#5487',
  context:
    'Post-Frontier P5: deep upgrades completing Pillars 2, 3, 4, 5, and 7 (H0/H2 voids, calibrated Level-k rehearsal, online k_i estimator, conformalized SCM wrapper, longitudinal human-growth tracker).',
} as const satisfies FlagSpec;
