import type { FlagSpec } from '../flag-spec.js';

export const OPENER_GATE_TIC_WORDS = {
  default: 'off',
  owner: 'voice',
  kind: 'experiment',
  expires: '2027-03-31',
  issue: '#6297',
} as const satisfies FlagSpec;
