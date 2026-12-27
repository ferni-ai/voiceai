import type { FlagSpec } from '../flag-spec.js';

export const FACT_ONE_PERSON = {
  default: 'off',
  owner: 'memory',
  kind: 'experiment',
  expires: '2027-03-24',
  issue: '#6222',
} as const satisfies FlagSpec;
