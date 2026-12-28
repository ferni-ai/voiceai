import type { FlagSpec } from '../flag-spec.js';

export const ACTION_GATE_SAFETY_SYNC = {
  default: 'off',
  owner: 'voice',
  kind: 'experiment',
  expires: '2027-03-21',
  issue: '#5974',
} as const satisfies FlagSpec;
