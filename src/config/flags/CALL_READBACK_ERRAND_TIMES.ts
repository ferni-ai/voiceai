import type { FlagSpec } from '../flag-spec.js';

export const CALL_READBACK_ERRAND_TIMES = {
  default: 'off',
  owner: 'outreach',
  kind: 'experiment',
  expires: '2027-03-28',
  issue: '#6425',
} as const satisfies FlagSpec;
