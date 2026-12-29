import type { FlagSpec } from '../flag-spec.js';

export const DAILY_CARE_CALL = {
  default: 'off',
  owner: 'voice',
  kind: 'experiment',
  expires: '2027-03-29',
  issue: '#6476',
} as const satisfies FlagSpec;
