import type { FlagSpec } from '../flag-spec.js';

// on (with MEMORY_VIEW=on): cuts MEMORY_VIEW (known.ts + API routes) over to read canonical OntologyClaim v2 and typed prediction items with provenance metadata and enables confirm, correct (AGM revision), retract, and hard_forget (forget-cascade + persisted forgetGeneration bump) actions; off: byte-identical legacy view and actions.
export const MEMORY_VIEW_CANONICAL = {
  default: 'off',
  owner: 'memory',
  kind: 'experiment',
  expires: '2027-03-09',
  issue: '#3682',
} as const satisfies FlagSpec;
