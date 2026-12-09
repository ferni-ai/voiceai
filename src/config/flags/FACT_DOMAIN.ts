import type { FlagSpec } from '../flag-spec.js';

// On: stamps the 7-domain OntologyDomain (W1) on facts, claims, edges, hyperedges, and predictions at write time (and derives domain for legacy v1 facts on read). Off: domain stamping is a no-op and stored shapes are unchanged.
export const FACT_DOMAIN = {
  default: 'off',
  owner: 'memory',
  kind: 'experiment',
  expires: '2027-03-09',
  issue: '#3682',
  context:
    'PR 3.1 Wave 3 (W1): 7-domain fact classification and write-time domain stamping; keep off until Wave 3 persona visibility cutover.',
} as const satisfies FlagSpec;
