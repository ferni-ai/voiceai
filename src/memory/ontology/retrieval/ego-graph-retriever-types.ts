/**
 * Types and base-result helpers for `ego-graph-retriever.ts` (PR 4.1, Wave 4).
 *
 * Pure module: zero Firestore or vendor SDK imports.
 *
 * @module memory/ontology/retrieval/ego-graph-retriever-types
 */

import type { Env } from '../../../config/env-flag.js';
import type { EntityId } from '../domain/primitives.js';
import type { EgoGraphBounds, VisibilityFilter } from './ego-graph-loader.js';
import type { EgoSnapshotHyperedge } from './ego-snapshot.js';
import type { RetrievalView, RetrievalViewWeights } from './intent-router.js';
import type { ScoredPrediction } from './multi-view-ppr.js';
import type {
  ExternalRankedCandidate,
  FusedRetrievalItem,
  RrfFusionOptions,
} from './rrf-fusion.js';

export interface EgoGraphRetrievalInput {
  readonly userId: string;
  readonly query: string;
  readonly seedEntityIds?: readonly EntityId[];
  readonly mode?: 'default' | 'cue_prefetch';
  readonly overrideViewWeights?: Partial<RetrievalViewWeights>;
  readonly asOf?: Date | string;
  readonly minConfidence?: number;
  readonly minForgetGeneration?: number;
  readonly bounds?: EgoGraphBounds;
  readonly visibilityFilter?: VisibilityFilter;
  readonly preferSnapshot?: boolean;
  readonly denseCandidates?: readonly ExternalRankedCandidate[];
  readonly lexicalCandidates?: readonly ExternalRankedCandidate[];
  readonly fusionOptions?: RrfFusionOptions;
  readonly pprAlpha?: number;
  readonly pprMaxIterations?: number;
  readonly timeoutMs?: number;
  readonly env?: Env;
}

export interface EgoGraphRetrievalMetrics {
  readonly source: 'disabled' | 'snapshot' | 'live_2hop' | 'fallback';
  readonly primaryView: RetrievalView | null;
  readonly viewWeights: RetrievalViewWeights | null;
  readonly nodeCount: number;
  readonly edgeCount: number;
  readonly hyperedgeCount: number;
  readonly predictionCount: number;
  readonly iterations: number;
  readonly converged: boolean;
  readonly loadMs: number;
  readonly pprMs: number;
  readonly fusionMs: number;
  readonly totalMs: number;
}

export interface EgoGraphRetrievalResult {
  readonly enabled: boolean;
  readonly fallbackUsed: boolean;
  readonly fallbackReason?: 'timeout' | 'error' | 'not_member';
  readonly results: readonly FusedRetrievalItem[];
  readonly matchedCueHyperedges: readonly EgoSnapshotHyperedge[];
  readonly activePredictions: readonly ScoredPrediction[];
  readonly metrics: EgoGraphRetrievalMetrics;
}

export function emptyRetrievalMetrics(
  source: EgoGraphRetrievalMetrics['source'],
  totalMs: number
): EgoGraphRetrievalMetrics {
  return {
    source,
    primaryView: null,
    viewWeights: null,
    nodeCount: 0,
    edgeCount: 0,
    hyperedgeCount: 0,
    predictionCount: 0,
    iterations: 0,
    converged: false,
    loadMs: 0,
    pprMs: 0,
    fusionMs: 0,
    totalMs,
  };
}

export function buildBaseOnlyResult(args: {
  enabled: boolean;
  fallbackUsed: boolean;
  source: EgoGraphRetrievalMetrics['source'];
  results: readonly FusedRetrievalItem[];
  totalMs: number;
  fallbackReason?: EgoGraphRetrievalResult['fallbackReason'];
}): EgoGraphRetrievalResult {
  return {
    enabled: args.enabled,
    fallbackUsed: args.fallbackUsed,
    ...(args.fallbackReason ? { fallbackReason: args.fallbackReason } : {}),
    results: args.results,
    matchedCueHyperedges: [],
    activePredictions: [],
    metrics: emptyRetrievalMetrics(args.source, args.totalMs),
  };
}
