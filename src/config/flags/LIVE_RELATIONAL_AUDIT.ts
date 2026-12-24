import type { FlagSpec } from '../flag-spec.js';

export const LIVE_RELATIONAL_AUDIT = {
  default: 'off',
  owner: 'voice',
  kind: 'experiment',
  expires: '2027-03-21',
  issue: '#5973',
} as const satisfies FlagSpec;
