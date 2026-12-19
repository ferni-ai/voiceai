import type { FlagSpec } from '../flag-spec.js';

// On: enables POST /api/frontier/coaching/prediction-contracts for closed-loop advice prediction-contract auditing, Brier/overconfidence grading, and high-confidence miss ownership. Off: returns false with byte-identical off behavior.
export const HORIZON0_PREDICTION_CONTRACTS = {
  default: 'off',
  owner: 'intelligence',
  kind: 'experiment',
  expires: '2027-06-01',
  issue: '#5487',
  context:
    'Horizon-Zero H2: Closed-loop advice prediction contracts grading realized outcomes via Brier score, signed overconfidence bias, due-window partitioning, and domain confidence-cap recalibration.',
} as const satisfies FlagSpec;
