import type { FlagSpec } from '../flag-spec.js';

// on: per-turn memory search gates on the vector leg's cosine (0.55), not the RRF score no memory reaches, and sends at most TURN_MEMORY_MAX_INJECT (default 3) memories a turn (turn-memory-scale.ts)
// on (with TURN_MEMORY_RRF_SCALE): per-turn memories pass a runner-up margin, and a model judge when TURN_MEMORY_RERANK_TIMEOUT_MS > 0 (turn-memory-rerank.ts)
export const TURN_MEMORY_RERANK = {
  default: 'off',
  owner: 'memory',
  kind: 'experiment',
  expires: '2027-05-31',
  issue: '#4845',
  context:
    'Retained during turn-memory retrieval fix verification and ontology retrieval migration.',
} as const satisfies FlagSpec;
