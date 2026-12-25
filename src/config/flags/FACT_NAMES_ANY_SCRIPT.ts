import type { FlagSpec } from '../flag-spec.js';

export const FACT_NAMES_ANY_SCRIPT = {
  default: 'off',
  owner: 'memory',
  kind: 'experiment',
  expires: '2027-03-24',
  issue: '#6230',
} as const satisfies FlagSpec;
