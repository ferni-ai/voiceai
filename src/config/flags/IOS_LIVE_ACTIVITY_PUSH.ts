import type { FlagSpec } from '../flag-spec.js';

export const IOS_LIVE_ACTIVITY_PUSH = {
  default: 'off',
  owner: 'platform',
  kind: 'experiment',
  expires: '2027-03-19',
  issue: '#5382',
} as const satisfies FlagSpec;
