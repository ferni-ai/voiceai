import type { FlagSpec } from '../flag-spec.js';

export const STANLEY_BROWN_WARM_PRESENCE = {
  default: 'off',
  owner: 'voice',
  kind: 'experiment',
  expires: '2027-03-21',
  issue: '#5975',
} as const satisfies FlagSpec;
