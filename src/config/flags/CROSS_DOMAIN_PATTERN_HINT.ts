import type { FlagSpec } from '../flag-spec.js';

export const CROSS_DOMAIN_PATTERN_HINT = {
  default: 'off',
  owner: 'intelligence',
  kind: 'experiment',
  expires: '2027-03-21',
  issue: '#5952',
} as const satisfies FlagSpec;
