import type { FlagSpec } from '../flag-spec.js';

// on (with SEMANTIC_RECALL=on): what was said on any earlier call, by either side, can be quoted
// (memory/recall/said-recall.ts); takes the place of RECALL_EPISODES
export const RECALL_EVERY_CALL = {
  default: 'off',
  owner: 'memory',
  kind: 'experiment',
  expires: '2027-03-22',
  issue: '#3682',
} as const satisfies FlagSpec;
