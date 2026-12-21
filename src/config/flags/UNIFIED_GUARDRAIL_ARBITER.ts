import type { FlagSpec } from '../flag-spec.js';

export const UNIFIED_GUARDRAIL_ARBITER = {
  default: 'off',
  owner: 'voice',
  kind: 'experiment',
  expires: '2027-03-21',
  issue: '#5972',
} as const satisfies FlagSpec;
