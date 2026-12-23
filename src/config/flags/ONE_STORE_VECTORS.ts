import type { FlagSpec } from '../flag-spec.js';

// on (with MEMORY_ONE_STORE=on and SEMANTIC_RECALL=on): every fact in the one store has a stored
// vector, so a call searches the whole store by meaning (memory/recall/one-store-index.ts)
export const ONE_STORE_VECTORS = {
  default: 'off',
  owner: 'memory',
  kind: 'experiment',
  expires: '2027-03-22',
  issue: '#3682',
} as const satisfies FlagSpec;
