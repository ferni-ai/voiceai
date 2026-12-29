import type { FlagSpec } from '../flag-spec.js';

export const REACTION_SCORE = {
  default: 'off',
  owner: 'intelligence',
  kind: 'experiment',
  expires: '2027-03-29',
  issue: '#6387',
} as const satisfies FlagSpec;
