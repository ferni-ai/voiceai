import type { FlagSpec } from '../flag-spec.js';

// on (with SEMANTIC_RECALL): when the caller asks about their own life, recall gives the
// nearest facts by meaning, with no cutoff (memory/recall/asked-recall.ts)
export const RECALL_ASKED = {
  default: 'off',
  owner: 'memory',
  kind: 'experiment',
  expires: '2027-03-22',
  issue: '#3682',
} as const satisfies FlagSpec;
