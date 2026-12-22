import type { FlagSpec } from '../flag-spec.js';

export const BITEMPORAL_MEMORY_ENGINE = {
  default: 'off',
  owner: 'memory',
  kind: 'experiment',
  expires: '2027-05-31',
  issue: '#5189',
  context:
    'Adds a deterministic pass to fact supersession: a newer fact closes an older live fact with the same subject and a one-value key (home, employer). Recall is unchanged.',
} as const satisfies FlagSpec;
