import type { FlagSpec } from '../flag-spec.js';

// On: enables polyhierarchical concept lattice evolution, weekly offline concept induction, k-anonymous global MKB promotion (distinctCallers >= 10), and non-destructive O(1) merge/split redirects (src/memory/ontology/). Off: zero-read/zero-write no-op.
export const ONTOLOGY_CONCEPT_EVOLUTION = {
  default: 'off',
  owner: 'memory',
  kind: 'experiment',
  expires: '2027-03-09',
  issue: '#3682',
  context:
    'PR 2.3 Wave 2 (#3682 Step 5): polyhierarchical concept lattice and weekly k-anonymous MKB evolution; keep off until Wave 2/5 cutover gates pass.',
} as const satisfies FlagSpec;
