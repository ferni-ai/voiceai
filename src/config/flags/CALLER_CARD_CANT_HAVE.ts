import type { FlagSpec } from '../flag-spec.js';

export const CALLER_CARD_CANT_HAVE = {
  default: 'off',
  owner: 'memory',
  kind: 'experiment',
  expires: '2027-03-24',
  issue: '#6212',
} as const satisfies FlagSpec;
