import type { FlagSpec } from '../flag-spec.js';

export const CALIBRATED_CHALLENGE = {
  default: 'off',
  owner: 'voice',
  kind: 'experiment',
  expires: '2027-03-29',
  issue: '#6481',
} as const satisfies FlagSpec;
