import type { FlagSpec } from '../flag-spec.js';

// On: enables Wave 4 ego-graph retrieval — compiled ontology_snapshots/ego_v2 single-doc loader, bounded 2-hop ego-graph traversal, 5-view MAGMA intent routing + HippoRAG 2 Personalized PageRank, R4 speculative interim prefetch, and RRF fusion with Vertex/BM25 candidates. Off: zero-read/zero-write no-op.
export const EGO_GRAPH_RETRIEVAL = {
  default: 'off',
  owner: 'memory',
  kind: 'experiment',
  expires: '2027-03-09',
  issue: '#3682',
  context:
    'PR 4.1 Wave 4 (#3682): sub-35ms multi-view PPR ego-graph retrieval & ego_v2 snapshot loader; keep off until Wave 4 cutover gates pass.',
} as const satisfies FlagSpec;
