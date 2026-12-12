import type { FlagSpec } from '../flag-spec.js';

// on: upgrades bogle_users/{uid}/facts writes to FACT_VERSION=2 (OntologyClaim) with strict ProvenanceSpan, Bayesian BeliefPosterior, DoubtMem write-time faithfulness gate, callee quarantine, R5 high-stakes confirm-before-store, and formal AGM EXP/REV/DUP/CON reconciliation in memory-writer.ts; off: byte-identical v1 behavior.
export const ONTOLOGY_CLAIM_V2 = {
  default: 'off',
  owner: 'memory',
  kind: 'experiment',
  expires: '2027-03-09',
  issue: '#1442',
} as const satisfies FlagSpec;
