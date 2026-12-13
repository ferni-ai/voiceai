/**
 * Multi-View Personalized PageRank (PPR) scorer across all 5 retrieval views:
 * `entity`, `causal`, `temporal`, `semantic`, and `cue` (PR 4.1, Wave 4).
 *
 * Pure deterministic power-iteration PPR using flat `Float64Array` buffers:
 * - Converges fast (`<= 15` iterations / epsilon early stop), hitting well under 35ms p95
 * - Deterministic tie-breaking (`score` desc, then opaque ID asc)
 * - Safely handles empty, single-node, and disconnected graphs (dangling-mass teleport)
 * - Surfaces `cueTrigger`-matched hyperedges and active `OntologyPrediction`s
 *
 * Pure module: zero Firestore or vendor SDK imports.
 *
 * @module memory/ontology/retrieval/multi-view-ppr
 */

import type { EntityId, OntologyDomain } from '../domain/primitives.js';
import type { LoadedEgoGraph } from './ego-graph-loader.js';
import type { EgoSnapshotHyperedge, EgoSnapshotPrediction } from './ego-snapshot.js';
import type { RetrievalViewWeights } from './intent-router.js';
import { buildIndexedPprGraph } from './ppr-graph-builder.js';

export type PprItemType = 'entity' | 'hyperedge' | 'prediction';

export interface PprRankedItem {
  readonly id: string;
  readonly itemType: PprItemType;
  readonly label: string;
  readonly score: number;
  readonly rank: number;
  readonly viewContributions: RetrievalViewWeights;
  readonly provenanceIds: readonly string[];
  readonly domain: OntologyDomain;
  readonly hopDistance?: number;
}

export interface MultiViewPprOptions {
  readonly query?: string;
  readonly viewWeights: RetrievalViewWeights;
  readonly seedEntityIds?: readonly EntityId[];
  readonly alpha?: number;
  readonly maxIterations?: number;
  readonly epsilon?: number;
  readonly topK?: number;
}

export interface ScoredPrediction {
  readonly prediction: EgoSnapshotPrediction;
  readonly score: number;
}

export interface MultiViewPprResult {
  readonly rankedItems: readonly PprRankedItem[];
  readonly matchedCueHyperedges: readonly EgoSnapshotHyperedge[];
  readonly activePredictions: readonly ScoredPrediction[];
  readonly iterations: number;
  readonly converged: boolean;
  readonly nodeCount: number;
  readonly edgeCount: number;
  readonly elapsedMs: number;
}

const DEFAULT_ALPHA = 0.5;
const DEFAULT_MAX_ITERATIONS = 12;
const HARD_MAX_ITERATIONS = 15;
const DEFAULT_EPSILON = 1e-5;

function toNormalizedViewContributions(
  arr: Float64Array,
  nodeIdx: number,
  fallback: RetrievalViewWeights
): RetrievalViewWeights {
  const o = nodeIdx * 5;
  const sum = arr[o] + arr[o + 1] + arr[o + 2] + arr[o + 3] + arr[o + 4];
  if (sum <= 0) return fallback;
  return {
    entity: arr[o] / sum,
    causal: arr[o + 1] / sum,
    temporal: arr[o + 2] / sum,
    semantic: arr[o + 3] / sum,
    cue: arr[o + 4] / sum,
  };
}

/**
 * Scores entities, hyperedges, and predictions in `ego` via deterministic 5-view
 * Personalized PageRank (`entity`, `causal`, `temporal`, `semantic`, `cue`).
 */
export function scoreMultiViewPpr(
  ego: LoadedEgoGraph,
  opts: MultiViewPprOptions
): MultiViewPprResult {
  const startMs = performance.now();
  const w = opts.viewWeights;
  const alpha =
    opts.alpha !== undefined && opts.alpha > 0 && opts.alpha < 1 ? opts.alpha : DEFAULT_ALPHA;
  const maxIter = Math.min(
    Math.max(1, Math.trunc(opts.maxIterations ?? DEFAULT_MAX_ITERATIONS)),
    HARD_MAX_ITERATIONS
  );
  const epsilon = opts.epsilon !== undefined && opts.epsilon > 0 ? opts.epsilon : DEFAULT_EPSILON;
  const topK = opts.topK !== undefined && opts.topK > 0 ? Math.trunc(opts.topK) : 25;
  const asOfMs = Date.parse(ego.asOfIso);

  const g = buildIndexedPprGraph(ego, w, opts.query ?? '', opts.seedEntityIds ?? ego.seedEntityIds);
  const rank = new Float64Array(g.teleport);
  const next = new Float64Array(g.nodeCount);
  let iterations = 0;
  let converged = g.nodeCount <= 1;

  if (g.nodeCount > 1) {
    for (let iter = 1; iter <= maxIter; iter++) {
      iterations = iter;
      next.fill(0);
      let danglingMass = 0;
      for (let u = 0; u < g.nodeCount; u++) {
        const deg = g.outSum[u];
        if (deg <= 0) {
          danglingMass += rank[u];
          continue;
        }
        const share = ((1 - alpha) * rank[u]) / deg;
        const nbrs = g.outNeighbors[u];
        const wts = g.outWeights[u];
        for (let k = 0; k < nbrs.length; k++) {
          next[nbrs[k]] += share * wts[k];
        }
      }
      const teleportScale = alpha + (1 - alpha) * danglingMass;
      let diff = 0;
      for (let i = 0; i < g.nodeCount; i++) {
        const val = next[i] + teleportScale * g.teleport[i];
        diff += Math.abs(val - rank[i]);
        rank[i] = val;
      }
      if (diff < epsilon) {
        converged = true;
        break;
      }
    }
  }

  const activePredictions: ScoredPrediction[] = ego.predictions
    .map((prediction) => {
      let connected = 0;
      for (const eid of prediction.targetEntityIds) {
        const idx = g.entityIdx.get(eid);
        if (idx !== undefined) connected += rank[idx];
      }
      for (const hid of prediction.targetHyperedgeIds) {
        const idx = g.hypIdx.get(hid);
        if (idx !== undefined) connected += rank[idx];
      }
      const inWindow =
        Date.parse(prediction.targetWindow.startAt) <= asOfMs &&
        Date.parse(prediction.targetWindow.endAt) >= asOfMs;
      const prior = prediction.confidence * (0.35 + 0.65 * prediction.urgency) * (0.15 + w.cue);
      const score = (connected * 0.75 + prior) * (inWindow ? 1.25 : 0.85);
      return { prediction, score };
    })
    .sort((a, b) => b.score - a.score || a.prediction.id.localeCompare(b.prediction.id));

  const rawItems: Array<Omit<PprRankedItem, 'rank'>> = [];
  for (let i = 0; i < g.entityCount; i++) {
    const entity = ego.entities[i];
    rawItems.push({
      id: entity.id,
      itemType: 'entity',
      label: entity.canonicalName,
      score: rank[i],
      viewContributions: toNormalizedViewContributions(g.viewMass, i, w),
      provenanceIds: [...g.provByNode[i]].sort(),
      domain: entity.domains[0],
      hopDistance: ego.hopByEntityId.get(entity.id),
    });
  }
  for (let i = 0; i < g.hypCount; i++) {
    const hyp = ego.hyperedges[i];
    const hNode = g.entityCount + i;
    rawItems.push({
      id: hyp.id,
      itemType: 'hyperedge',
      label: hyp.summary,
      score: rank[hNode],
      viewContributions: toNormalizedViewContributions(g.viewMass, hNode, w),
      provenanceIds: [...g.provByNode[hNode]].sort(),
      domain: hyp.domain,
    });
  }
  for (const { prediction, score } of activePredictions) {
    rawItems.push({
      id: prediction.id,
      itemType: 'prediction',
      label: prediction.summary,
      score,
      viewContributions: {
        entity: w.entity * 0.25,
        causal: w.causal * 0.25,
        temporal: w.temporal * 0.2,
        semantic: w.semantic * 0.1,
        cue: Math.min(1, w.cue * 0.2 + 0.35),
      },
      provenanceIds: [...prediction.evidenceClaimIds].sort(),
      domain: prediction.domain,
    });
  }

  const rankedItems: PprRankedItem[] = rawItems
    .sort((a, b) => b.score - a.score || a.id.localeCompare(b.id))
    .slice(0, topK)
    .map((item, idx) => ({ ...item, rank: idx + 1 }));

  return {
    rankedItems,
    matchedCueHyperedges: g.matchedCueHyperedges,
    activePredictions,
    iterations,
    converged,
    nodeCount: g.nodeCount,
    edgeCount: g.activeEdgeLinks,
    elapsedMs: performance.now() - startMs,
  };
}
