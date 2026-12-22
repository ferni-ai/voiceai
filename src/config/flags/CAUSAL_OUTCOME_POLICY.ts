import type { FlagSpec } from '../flag-spec.js';

// on: Synthesize shrinkage-stabilized coaching momentum, friction, and bounded candor policy from zero-PII life-outcome deltas. Read in services/outcomes/causal-policy-adapter.ts.
export const CAUSAL_OUTCOME_POLICY = {
  default: 'off',
  owner: 'voice',
  kind: 'experiment',
  expires: '2027-05-31',
  issue: '#4639',
  context:
    'closed-loop Empirical-Bayes coaching & anti-sycophancy candor policy over 30/90/365-day life outcomes',
} as const satisfies FlagSpec;
