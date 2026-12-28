import type { FlagSpec } from '../flag-spec.js';

export const PERSONAL_VOCAL_BASELINE = {
  default: 'off',
  owner: 'voice',
  kind: 'experiment',
  expires: '2027-03-20',
  issue: '#5942',
} as const satisfies FlagSpec;
