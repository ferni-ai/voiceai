/**
 * Flag-gated (`EGO_GRAPH_RETRIEVAL`) ego-graph retrieval orchestrator (PR 4.1, Wave 4).
 *
 * Coordinates:
 * 1. Flag gate (`EGO_GRAPH_RETRIEVAL=off` -> strict zero-read/zero-write no-op)
 * 2. 5-view MAGMA intent routing (`routeRetrievalIntent`)
 * 3. Bounded 2-hop ego-graph / `ego_v2` snapshot loading (`loadEgoGraph`)
 * 4. Multi-view Personalized PageRank (`scoreMultiViewPpr`)
 * 5. RRF fusion with external Vertex dense + BM25 lexical candidates (`fuseMultiViewRrf`)
 * 6. Strict timeout guard (default 150ms p95 budget) + clean fallback to base candidates
 * 7. Zero-PII structured telemetry logging (counts, latencies, view weights, iterations only)
 *
 * Pure orchestration over ports: zero Firestore or vendor SDK imports.
 *
 * @module memory/ontology/retrieval/ego-graph-retriever
 */

import { flagOn, type Env } from '../../../config/env-flag.js';
import { createLogger } from '../../../utils/safe-logger.js';
import { isValidMemberUserId } from '../use-cases/entity-redirect.js';
import { loadEgoGraph, type EgoGraphLoaderDeps } from './ego-graph-loader.js';
import {
  buildBaseOnlyResult,
  emptyRetrievalMetrics,
  type EgoGraphRetrievalInput,
  type EgoGraphRetrievalMetrics,
  type EgoGraphRetrievalResult,
} from './ego-graph-retriever-types.js';
import { routeRetrievalIntent } from './intent-router.js';
import { scoreMultiViewPpr } from './multi-view-ppr.js';
import {
  fuseMultiViewRrf,
  type ExternalRankedCandidate,
  type FusedRetrievalItem,
  type RrfFusionOptions,
} from './rrf-fusion.js';

export type {
  EgoGraphRetrievalInput,
  EgoGraphRetrievalMetrics,
  EgoGraphRetrievalResult,
} from './ego-graph-retriever-types.js';

const log = createLogger({ module: 'ontology-ego-retriever' });

export const DEFAULT_RETRIEVAL_TIMEOUT_MS = 150;

export function egoGraphRetrievalEnabled(env: Env = process.env): boolean {
  return flagOn('EGO_GRAPH_RETRIEVAL', env);
}

class RetrievalTimeoutError extends Error {
  constructor() {
    super('ego-graph-retriever: load timeout');
  }
}

async function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  const timeoutPromise = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new RetrievalTimeoutError()), timeoutMs);
  });
  try {
    return await Promise.race([promise, timeoutPromise]);
  } finally {
    if (timer !== null) clearTimeout(timer);
  }
}

function fuseBaseOnly(
  dense: readonly ExternalRankedCandidate[],
  lexical: readonly ExternalRankedCandidate[],
  fusionOptions: RrfFusionOptions | undefined
): readonly FusedRetrievalItem[] {
  return dense.length > 0 || lexical.length > 0
    ? fuseMultiViewRrf([], dense, lexical, fusionOptions)
    : [];
}

async function runEnabledRetrieval(
  deps: EgoGraphLoaderDeps,
  input: EgoGraphRetrievalInput,
  dense: readonly ExternalRankedCandidate[],
  lexical: readonly ExternalRankedCandidate[],
  timeoutMs: number,
  startMs: number
): Promise<EgoGraphRetrievalResult> {
  const routed = routeRetrievalIntent(input.query, {
    mode: input.mode,
    hasSeedEntities: (input.seedEntityIds?.length ?? 0) > 0,
    overrideWeights: input.overrideViewWeights,
  });

  try {
    const ego = await withTimeout(
      loadEgoGraph(deps, input.userId, {
        seedEntityIds: input.seedEntityIds,
        asOf: input.asOf,
        minConfidence: input.minConfidence,
        minForgetGeneration: input.minForgetGeneration,
        bounds: {
          ...input.bounds,
          timeBudgetMs: Math.min(input.bounds?.timeBudgetMs ?? timeoutMs, timeoutMs),
        },
        visibilityFilter: input.visibilityFilter,
        preferSnapshot: input.preferSnapshot,
      }),
      timeoutMs
    );

    const ppr = scoreMultiViewPpr(ego, {
      query: input.query,
      viewWeights: routed.weights,
      seedEntityIds: input.seedEntityIds,
      alpha: input.pprAlpha,
      maxIterations: input.pprMaxIterations,
      topK: input.fusionOptions?.topK ?? 25,
    });

    const fusionStart = performance.now();
    const results = fuseMultiViewRrf(ppr.rankedItems, dense, lexical, input.fusionOptions);
    const fusionMs = performance.now() - fusionStart;
    const totalMs = performance.now() - startMs;

    const metrics: EgoGraphRetrievalMetrics = {
      source: ego.source,
      primaryView: routed.primaryView,
      viewWeights: routed.weights,
      nodeCount: ppr.nodeCount,
      edgeCount: ego.edges.length,
      hyperedgeCount: ego.hyperedges.length,
      predictionCount: ego.predictions.length,
      iterations: ppr.iterations,
      converged: ppr.converged,
      loadMs: ego.elapsedMs,
      pprMs: ppr.elapsedMs,
      fusionMs,
      totalMs,
    };
    log.info(
      {
        uid: input.userId,
        ...metrics,
        matchedCueCount: ppr.matchedCueHyperedges.length,
        resultCount: results.length,
        loadMs: Math.round(ego.elapsedMs * 100) / 100,
        pprMs: Math.round(ppr.elapsedMs * 100) / 100,
        fusionMs: Math.round(fusionMs * 100) / 100,
        totalMs: Math.round(totalMs * 100) / 100,
      },
      'Ego-graph multi-view retrieval completed'
    );

    return {
      enabled: true,
      fallbackUsed: false,
      results,
      matchedCueHyperedges: ppr.matchedCueHyperedges,
      activePredictions: ppr.activePredictions,
      metrics,
    };
  } catch (err) {
    const fallbackReason = err instanceof RetrievalTimeoutError ? 'timeout' : 'error';
    const totalMs = performance.now() - startMs;
    log.warn(
      {
        uid: input.userId,
        reason: fallbackReason,
        primaryView: routed.primaryView,
        denseCount: dense.length,
        lexicalCount: lexical.length,
        totalMs: Math.round(totalMs * 100) / 100,
      },
      'Ego-graph retrieval fell back to base candidates'
    );
    return {
      enabled: true,
      fallbackUsed: true,
      fallbackReason,
      results: fuseMultiViewRrf([], dense, lexical, input.fusionOptions),
      matchedCueHyperedges: [],
      activePredictions: [],
      metrics: {
        ...emptyRetrievalMetrics('fallback', totalMs),
        primaryView: routed.primaryView,
        viewWeights: routed.weights,
      },
    };
  }
}

/**
 * Retrieves ranked ontology + dense + lexical context via 5-view PPR and RRF fusion.
 * When `EGO_GRAPH_RETRIEVAL` is off, performs zero store reads/writes and returns
 * base external candidate fusion untouched.
 */
export async function retrieveWithEgoGraph(
  deps: EgoGraphLoaderDeps,
  input: EgoGraphRetrievalInput
): Promise<EgoGraphRetrievalResult> {
  const startMs = performance.now();
  const env = input.env ?? process.env;
  const dense = input.denseCandidates ?? [];
  const lexical = input.lexicalCandidates ?? [];

  if (!egoGraphRetrievalEnabled(env)) {
    return buildBaseOnlyResult({
      enabled: false,
      fallbackUsed: false,
      source: 'disabled',
      results: fuseBaseOnly(dense, lexical, input.fusionOptions),
      totalMs: performance.now() - startMs,
    });
  }
  if (!isValidMemberUserId(input.userId)) {
    return buildBaseOnlyResult({
      enabled: true,
      fallbackUsed: true,
      source: 'fallback',
      results: fuseBaseOnly(dense, lexical, input.fusionOptions),
      totalMs: performance.now() - startMs,
      fallbackReason: 'not_member',
    });
  }

  const timeoutMs =
    input.timeoutMs !== undefined && input.timeoutMs > 0
      ? input.timeoutMs
      : DEFAULT_RETRIEVAL_TIMEOUT_MS;
  return runEnabledRetrieval(deps, input, dense, lexical, timeoutMs, startMs);
}
