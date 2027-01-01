import type { FlagSpec } from '../flag-spec.js';

export const JUDGED_ORDINARY_FOLLOW_UPS = {
  default: 'off',
  owner: 'outreach',
  kind: 'experiment',
  expires: '2027-03-29',
  issue: '#6519',
} as const satisfies FlagSpec;
