import type { FlagSpec } from '../flag-spec.js';

// On: enables PR 2.4 Wave 2 bidirectional ontology mappers (world_facts, LifeDataStore, mind_model, Activity ledger) and external source-record ports (Calendar/EventKit, Contacts, Plaid live totals, Spotify, Gmail) in src/memory/ontology/{mapping,ports}/. Off: all mappers and ports are strict zero-read/zero-write no-ops.
export const ONTOLOGY_MAPPERS = {
  default: 'off',
  owner: 'memory',
  kind: 'experiment',
  expires: '2027-03-09',
  issue: '#3682',
  context:
    'PR 2.4 Wave 2 (#3682 Step 5): bidirectional store mappers and source-record ports; keep off until Wave 2/4 cutover gates pass.',
} as const satisfies FlagSpec;
