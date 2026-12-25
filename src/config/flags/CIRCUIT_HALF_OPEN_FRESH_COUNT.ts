import type { FlagSpec } from '../flag-spec.js';

export const CIRCUIT_HALF_OPEN_FRESH_COUNT = {
  default: 'off',
  owner: 'platform',
  kind: 'experiment',
  expires: '2027-03-25',
  issue: '#6242',
} as const satisfies FlagSpec;
