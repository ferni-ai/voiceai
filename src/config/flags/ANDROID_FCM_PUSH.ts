import type { FlagSpec } from '../flag-spec.js';

export const ANDROID_FCM_PUSH = {
  default: 'off',
  owner: 'platform',
  kind: 'experiment',
  expires: '2027-03-19',
  issue: '#5382',
} as const satisfies FlagSpec;
