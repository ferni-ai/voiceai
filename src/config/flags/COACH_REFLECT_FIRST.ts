import type { FlagSpec } from '../flag-spec.js';

export const COACH_REFLECT_FIRST = {
  default: 'off',
  owner: 'intelligence',
  kind: 'experiment',
  expires: '2027-03-19',
  issue: '#5567',
} as const satisfies FlagSpec;
