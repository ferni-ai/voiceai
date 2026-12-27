import type { FlagSpec } from '../flag-spec.js';

// on (with SEMANTIC_RECALL): facts are stored with their vectors, and recall finds older ones by meaning (stored-fact-vectors.ts)
export const RECALL_VECTOR_INDEX = {
  default: 'off',
  owner: 'memory',
  kind: 'experiment',
  expires: '2027-05-31',
  issue: '#4639',
  context:
    'Extended ahead of the 2027-01-15 flag-expiry lock while memory subsystem consolidates into the frontier ontology.',
} as const satisfies FlagSpec;
