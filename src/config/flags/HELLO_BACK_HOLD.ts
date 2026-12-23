import type { FlagSpec } from '../flag-spec.js';

export const HELLO_BACK_HOLD = {
  default: 'off',
  owner: 'voice',
  kind: 'experiment',
  expires: '2027-03-10',
  issue: '#4965',
} as const satisfies FlagSpec;
