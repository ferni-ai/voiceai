import type { FlagSpec } from '../flag-spec.js';

// on: enables cardinality-aware bi-temporal supersession & immutable-fact protection inside
// memory/recall/fact-validity-recall.ts#filterSupersededRecalls (via memory/domain/bi-temporal.ts).
// off: existing timestamp-only factKey deduplication in filterSupersededRecalls.
export const MEMORY_BI_TEMPORAL = {
  default: 'off',
  owner: 'memory',
  kind: 'experiment',
  expires: '2027-03-22',
  issue: '#6031',
} as const satisfies FlagSpec;
