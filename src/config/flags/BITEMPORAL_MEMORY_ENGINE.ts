import type { FlagSpec } from '../flag-spec.js';

export const BITEMPORAL_MEMORY_ENGINE = {
  default: 'off',
  owner: 'memory',
  kind: 'experiment',
  expires: '2027-05-31',
  issue: '#5189',
  context:
    'Adds a deterministic pass to fact supersession when the model gives no reading: a newer open fact that began no earlier closes an older live fact with the same subject and a one-value key (home, employer). Recall is unchanged.',
} as const satisfies FlagSpec;
