import type { FlagSpec } from '../flag-spec.js';

export const DIRECTOR_NOTES_BEFORE_WORDS = {
  default: 'off',
  owner: 'voice',
  kind: 'experiment',
  expires: '2027-03-08',
  issue: '#1416',
} as const satisfies FlagSpec;
