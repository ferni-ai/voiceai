import type { FlagSpec } from '../flag-spec.js';

export const SAVE_TURNS_AFTER_READS = {
  default: 'off',
  owner: 'memory',
  kind: 'experiment',
  expires: '2027-03-24',
  issue: '#6210',
} as const satisfies FlagSpec;
