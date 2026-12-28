import type { FlagSpec } from '../flag-spec.js';

export const UNIFIED_CRISIS_KERNEL = {
  default: 'off',
  owner: 'voice',
  kind: 'experiment',
  expires: '2027-03-21',
  issue: '#5970',
} as const satisfies FlagSpec;
