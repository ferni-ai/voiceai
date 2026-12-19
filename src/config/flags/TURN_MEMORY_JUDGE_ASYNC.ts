import type { FlagSpec } from '../flag-spec.js';

// on (with TURN_MEMORY_RERANK): the judge runs in the background and its picks join the next caller turn's memories (turn-memory-pending.ts)
export const TURN_MEMORY_JUDGE_ASYNC = {
  default: 'off',
  owner: 'memory',
  kind: 'experiment',
  expires: '2027-05-31',
  issue: '#4845',
  context:
    'Retained during turn-memory retrieval fix verification and ontology retrieval migration.',
} as const satisfies FlagSpec;
