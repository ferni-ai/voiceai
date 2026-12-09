import type { FlagSpec } from '../flag-spec.js';

// off | shadow | on: canonical bogle_users/{uid}/facts recall reader (memory/recall/one-store-reader.ts).
// shadow runs alongside legacy dynamic_facts recall and logs zero-PII parity metrics only;
// on serves canonical OntologyClaim/Fact entries into session recall; off is byte-identical to base.
export const MEMORY_ONE_STORE = {
  default: 'off',
  owner: 'memory',
  kind: 'experiment',
  expires: '2027-03-09',
  issue: '#3682',
} as const satisfies FlagSpec;
