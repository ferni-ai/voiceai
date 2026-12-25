import type { FlagSpec } from '../flag-spec.js';

// On: enables canonical ontology entity writes, Unicode-safe resolution (C2), junk-entity guard (#1920), and transactional merge-with-redirect under bogle_users/{uid}/ontology_entities (src/memory/ontology/). Off: ontology entity writes and lookups are no-ops.
export const ONTOLOGY_CORE = {
  default: 'off',
  owner: 'memory',
  kind: 'experiment',
  expires: '2027-03-09',
  issue: '#3682',
  context:
    'PR 2.1 Wave 2 (#3682 Step 5): core ontology entities substrate; keep off until Wave 2/4 cutover gates pass.',
} as const satisfies FlagSpec;
