import type { FlagSpec } from '../flag-spec.js';

export const EARNED_PUSHBACK_COACHING = {
  default: 'off',
  owner: 'intelligence',
  kind: 'experiment',
  expires: '2027-03-20',
  issue: '#5950',
} as const satisfies FlagSpec;
