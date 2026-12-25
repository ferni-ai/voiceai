import type { FlagSpec } from '../flag-spec.js';

export const CIRCUIT_ONE_CLASS = {
  default: 'off',
  owner: 'platform',
  kind: 'experiment',
  expires: '2027-03-25',
  issue: '#6260',
} as const satisfies FlagSpec;
