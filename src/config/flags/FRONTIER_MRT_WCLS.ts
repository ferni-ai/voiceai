import type { FlagSpec } from '../flag-spec.js';

// On: enables Micro-Randomized Trial (MRT) decision-point propensity assignment and Weighted & Centered Least Squares (WCLS) proximal causal excursion estimation on POST /wearables/causal-mrt. Off: endpoint returns false with byte-identical off behavior.
export const FRONTIER_MRT_WCLS = {
  default: 'off',
  owner: 'intelligence',
  kind: 'experiment',
  expires: '2027-05-31',
  issue: '#5487',
  context:
    'Beyond-Frontier 2027 PR D: micro-randomized trial propensity assignment with quiet-hour/burden guardrails and WCLS causal excursion estimator.',
} as const satisfies FlagSpec;
