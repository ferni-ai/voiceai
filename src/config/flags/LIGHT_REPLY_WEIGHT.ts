import type { FlagSpec } from '../flag-spec.js';

export const LIGHT_REPLY_WEIGHT = {
  default: 'off',
  owner: 'voice',
  kind: 'experiment',
  expires: '2027-03-22',
  issue: '#6093',
} as const satisfies FlagSpec;
