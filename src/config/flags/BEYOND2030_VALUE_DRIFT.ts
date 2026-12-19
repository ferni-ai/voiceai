import type { FlagSpec } from '../flag-spec.js';

// On: enables POST /api/ambient-mode/value-drift for null-calibrated Rawlsian reflective equilibrium and value-drift detection. Off: returns false with byte-identical off behavior.
export const BEYOND2030_VALUE_DRIFT = {
  default: 'off',
  owner: 'intelligence',
  kind: 'experiment',
  expires: '2027-06-01',
  issue: '#5487',
  context:
    'Beyond-2030 B5: Rawlsian reflective equilibrium comparing stated values, revealed time shares, and experienced fulfillment via chi-squared null-calibrated Jensen-Shannon divergence.',
} as const satisfies FlagSpec;
