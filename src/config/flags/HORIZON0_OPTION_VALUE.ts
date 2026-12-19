import type { FlagSpec } from '../flag-spec.js';

// On: enables POST /plaid/horizon0/option-value for analytical real-options and one-way vs two-way door reversibility evaluation. Off: returns false with byte-identical off behavior.
export const HORIZON0_OPTION_VALUE = {
  default: 'off',
  owner: 'intelligence',
  kind: 'experiment',
  expires: '2027-06-01',
  issue: '#5487',
  context:
    'Horizon-Zero H4: Analytical Gaussian real-options and value-of-information evaluator comparing commit-now (with reversal cost) vs probe-and-wait vs decline for one-way and two-way door decisions.',
} as const satisfies FlagSpec;
