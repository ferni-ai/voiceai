import type { FlagSpec } from '../flag-spec.js';

export const TURN_MEMORY_RRF_SCALE = {
  default: 'off',
  owner: 'memory',
  kind: 'experiment',
  expires: '2027-05-31',
  issue: '#4845',
  context:
    'Retained during turn-memory retrieval fix verification and ontology retrieval migration.',
} as const satisfies FlagSpec;
