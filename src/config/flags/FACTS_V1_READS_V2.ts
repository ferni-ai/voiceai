import type { FlagSpec } from '../flag-spec.js';

// on: with ONTOLOGY_CLAIM_V2 off, the memory writer reads a stored v2 claim (the one-store backfill writes them) as the v1 fact it carries instead of skipping it as unreadable, so a repeat is a NOOP and a new single value retires it; a claim it changes is written back as v2 with its v2 fields kept. Read in memory/writer/memory-writer.ts.
export const FACTS_V1_READS_V2 = {
  default: 'off',
  owner: 'memory',
  kind: 'experiment',
  expires: '2027-06-26',
  issue: '#3682',
} as const satisfies FlagSpec;
