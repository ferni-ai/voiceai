/**
 * Public barrel for Wave 4 ego-graph retrieval (PR 4.1):
 * - Compiled `ontology_snapshots/ego_v2` snapshot schema, parser, and compiler
 * - Bounded 2-hop ego-graph loader with bi-temporal `asOf` and `visibilityFilter`
 * - 5-view MAGMA intent router (`entity`, `causal`, `temporal`, `semantic`, `cue`)
 * - Deterministic HippoRAG 2 multi-view Personalized PageRank scorer
 * - Reciprocal Rank Fusion (RRF) with dense + lexical candidates
 * - R4 speculative interim-transcript prefetcher
 * - Flag-gated (`EGO_GRAPH_RETRIEVAL`) retrieval orchestrator
 *
 * @module memory/ontology/retrieval
 */

export {
  EGO_SNAPSHOT_DOC_ID,
  EGO_SNAPSHOT_MAX_BYTES,
  EGO_SNAPSHOT_MAX_EDGES,
  EGO_SNAPSHOT_MAX_ENTITIES,
  EGO_SNAPSHOT_MAX_HYPEREDGES,
  EGO_SNAPSHOT_MAX_PREDICTIONS,
  projectEdgeToSnapshot,
  projectEntityToSnapshot,
  projectHyperedgeToSnapshot,
  projectPredictionToSnapshot,
  toEgoSnapshotV2,
  type EgoSnapshotEdge,
  type EgoSnapshotEntity,
  type EgoSnapshotHyperedge,
  type EgoSnapshotPrediction,
  type EgoSnapshotV2,
  type EgoTemporalBounds,
} from './ego-snapshot.js';

export {
  compileEgoSnapshot,
  type CompileEgoSnapshotDeps,
  type CompileEgoSnapshotOptions,
  type CompileEgoSnapshotResult,
} from './ego-snapshot-compiler.js';

export {
  isTemporalActiveAt,
  loadEgoGraph,
  type EgoGraphBounds,
  type EgoGraphLoaderDeps,
  type EgoVisibilityContext,
  type LoadEgoGraphOptions,
  type LoadedEgoGraph,
  type VisibilityFilter,
} from './ego-graph-loader.js';

export {
  RETRIEVAL_VIEWS,
  normalizeViewWeights,
  routeRetrievalIntent,
  type RetrievalView,
  type RetrievalViewWeights,
  type RouteIntentOptions,
  type RoutedIntent,
} from './intent-router.js';

export {
  scoreMultiViewPpr,
  type MultiViewPprOptions,
  type MultiViewPprResult,
  type PprItemType,
  type PprRankedItem,
  type ScoredPrediction,
} from './multi-view-ppr.js';

export {
  DEFAULT_RRF_K,
  fuseMultiViewRrf,
  type ExternalRankedCandidate,
  type FusedRetrievalItem,
  type RrfFusionOptions,
  type RrfSourceContribution,
} from './rrf-fusion.js';

export {
  createSpeculativePrefetcher,
  normalizePrefetchQuery,
  type FinalTurnConsumeResult,
  type SpeculativePrefetchOptions,
  type SpeculativePrefetchStats,
  type SpeculativePrefetcher,
} from './speculative-prefetch.js';

export {
  DEFAULT_RETRIEVAL_TIMEOUT_MS,
  egoGraphRetrievalEnabled,
  retrieveWithEgoGraph,
  type EgoGraphRetrievalInput,
  type EgoGraphRetrievalMetrics,
  type EgoGraphRetrievalResult,
} from './ego-graph-retriever.js';
