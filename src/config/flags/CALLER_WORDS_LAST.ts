import type { FlagSpec } from '../flag-spec.js';

export const CALLER_WORDS_LAST = {
  default: 'off',
  owner: 'voice',
  kind: 'experiment',
  expires: '2027-03-22',
  issue: '#6063',
} as const satisfies FlagSpec;
