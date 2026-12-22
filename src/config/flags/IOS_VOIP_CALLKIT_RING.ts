import type { FlagSpec } from '../flag-spec.js';

export const IOS_VOIP_CALLKIT_RING = {
  default: 'off',
  owner: 'platform',
  kind: 'experiment',
  expires: '2027-03-19',
  issue: '#5382',
} as const satisfies FlagSpec;
