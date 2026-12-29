import type { FlagSpec } from '../flag-spec.js';

export const RESPONSIVENESS_CHECK = {
  default: 'off',
  owner: 'voice',
  kind: 'experiment',
  expires: '2027-03-29',
  issue: '#6509',
} as const satisfies FlagSpec;
