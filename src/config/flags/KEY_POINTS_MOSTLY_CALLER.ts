import type { FlagSpec } from '../flag-spec.js';

export const KEY_POINTS_MOSTLY_CALLER = {
  default: 'off',
  owner: 'memory',
  kind: 'experiment',
  expires: '2027-03-31',
  issue: '#6017',
} as const satisfies FlagSpec;
