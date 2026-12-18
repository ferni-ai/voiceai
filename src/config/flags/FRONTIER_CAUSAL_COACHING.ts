import type { FlagSpec } from '../flag-spec.js';

// On: enables 2-layer Bayesian trait-state Kalman decomposition and delayed-feedback contextual uplift coaching bandit on /api/frontier/coaching/{state,uplift}. Off: routes return false with byte-identical off behavior.
export const FRONTIER_CAUSAL_COACHING = {
  default: 'off',
  owner: 'intelligence',
  kind: 'experiment',
  expires: '2027-05-31',
  issue: '#5487',
  context:
    'Frontier 2027 PR 2: trait-state latent Kalman filter, conformal calibration, and causal uplift coaching bandit.',
} as const satisfies FlagSpec;
