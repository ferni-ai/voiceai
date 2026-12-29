import type { FlagSpec } from '../flag-spec.js';

export const MISSED_DAY_RESCUE = {
  default: 'off',
  owner: 'outreach',
  kind: 'experiment',
  expires: '2027-03-29',
  issue: '#6542',
} as const satisfies FlagSpec;
