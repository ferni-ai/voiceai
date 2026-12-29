import type { FlagSpec } from '../flag-spec.js';

export const FOLLOW_THROUGH_CALL_ONLY_COMMITMENTS = {
  default: 'off',
  owner: 'outreach',
  kind: 'experiment',
  expires: '2027-03-29',
  issue: '#6519',
} as const satisfies FlagSpec;
