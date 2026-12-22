import type { FlagSpec } from '../flag-spec.js';

// on: Rank retrieved turn memories using salience, recency half-life, corroboration boost, and supersession penalty while pinning safety/crisis memories. Read in intelligence/context-builders/memory/salience-supersession-ranker.ts and memory-retrieval-builder.ts.
export const CONTEXT_SALIENCE_RANKING = {
  default: 'off',
  owner: 'memory',
  kind: 'experiment',
  expires: '2027-05-31',
  issue: '#4639',
} as const satisfies FlagSpec;
