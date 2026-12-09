/**
 * Indexed 5-view adjacency, cue-trigger matching, and personalization builder for
 * `multi-view-ppr.ts` (PR 4.1, Wave 4).
 *
 * Pure module: zero Firestore or vendor SDK imports.
 *
 * @module memory/ontology/retrieval/ppr-graph-builder
 */

import type { EntityId, HyperedgeId } from '../domain/primitives.js';
import type { LoadedEgoGraph } from './ego-graph-loader.js';
import type { EgoSnapshotHyperedge } from './ego-snapshot.js';
import type { RetrievalViewWeights } from './intent-router.js';
import {
  fastEntityOverlap,
  fastTextOverlap,
  isCueTriggerMatched,
  tokenizeQuery,
} from './ppr-text-match.js';

export interface IndexedPprGraph {
  readonly nodeCount: number;
  readonly entityCount: number;
  readonly hypCount: number;
  readonly entityIdx: ReadonlyMap<EntityId, number>;
  readonly hypIdx: ReadonlyMap<HyperedgeId, number>;
  readonly outNeighbors: ReadonlyArray<readonly number[]>;
  readonly outWeights: ReadonlyArray<readonly number[]>;
  readonly outSum: Float64Array;
  readonly viewMass: Float64Array;
  readonly provByNode: ReadonlyArray<ReadonlySet<string>>;
  readonly teleport: Float64Array;
  readonly matchedCueHyperedges: readonly EgoSnapshotHyperedge[];
  readonly activeEdgeLinks: number;
}

interface GraphAccum {
  readonly outNeighbors: number[][];
  readonly outWeights: number[][];
  readonly outSum: Float64Array;
  readonly viewMass: Float64Array;
  readonly provByNode: Array<Set<string>>;
  activeEdgeLinks: number;
}

function addDirected(acc: GraphAccum, u: number, v: number, weight: number): void {
  if (u === v || weight <= 0) return;
  acc.outNeighbors[u].push(v);
  acc.outWeights[u].push(weight);
  acc.outSum[u] += weight;
}

function addViewMass(
  acc: GraphAccum,
  idx: number,
  mass: readonly [number, number, number, number, number]
): void {
  const o = idx * 5;
  acc.viewMass[o] += mass[0];
  acc.viewMass[o + 1] += mass[1];
  acc.viewMass[o + 2] += mass[2];
  acc.viewMass[o + 3] += mass[3];
  acc.viewMass[o + 4] += mass[4];
}

function populateBinaryEdges(
  ego: LoadedEgoGraph,
  entityIdx: ReadonlyMap<EntityId, number>,
  w: RetrievalViewWeights,
  acc: GraphAccum
): void {
  for (const edge of ego.edges) {
    const u = entityIdx.get(edge.sourceId);
    const v = entityIdx.get(edge.targetId);
    if (u === undefined || v === undefined) continue;
    let ve = 0;
    let vc = 0;
    let vt = 0;
    let vs = 0;
    let vq = 0;
    for (const view of edge.views) {
      if (view === 'entity') ve = w.entity;
      else if (view === 'causal') vc = w.causal;
      else if (view === 'temporal') vt = w.temporal;
      else if (view === 'semantic') vs += w.semantic;
      else if (view === 'volitional') {
        vs += w.semantic * 0.6;
        vq = w.cue * 0.4;
      }
    }
    const viewTotal = ve + vc + vt + vs + vq;
    if (viewTotal <= 0) continue;

    const quality = edge.strength * edge.beliefMean * (1 - edge.beliefVariance);
    const weight = viewTotal * quality;
    if (weight <= 0) continue;

    addDirected(acc, u, v, weight);
    addDirected(acc, v, u, weight * 0.35);
    const m: readonly [number, number, number, number, number] = [
      ve * quality,
      vc * quality,
      vt * quality,
      vs * quality,
      vq * quality,
    ];
    addViewMass(acc, u, m);
    addViewMass(acc, v, m);
    for (const cid of edge.supportingClaimIds) {
      acc.provByNode[u].add(cid);
      acc.provByNode[v].add(cid);
    }
    acc.activeEdgeLinks++;
  }
}

function linkCausalNeighbors(
  acc: GraphAccum,
  hNode: number,
  neighborIds: readonly HyperedgeId[],
  hypIdx: ReadonlyMap<HyperedgeId, number>,
  w: RetrievalViewWeights,
  quality: number,
  forward: boolean
): void {
  const cw = (w.causal + 0.4 * w.temporal) * quality;
  const m: readonly [number, number, number, number, number] = [
    0,
    w.causal * quality,
    0.4 * w.temporal * quality,
    0,
    0,
  ];
  for (const nid of neighborIds) {
    const other = hypIdx.get(nid);
    if (other === undefined) continue;
    addDirected(acc, forward ? hNode : other, forward ? other : hNode, cw);
    addDirected(acc, forward ? other : hNode, forward ? hNode : other, cw * 0.3);
    addViewMass(acc, hNode, m);
  }
}

function populateHyperedgeLinks(
  ego: LoadedEgoGraph,
  entityIdx: ReadonlyMap<EntityId, number>,
  hypIdx: ReadonlyMap<HyperedgeId, number>,
  matchedCueSet: ReadonlySet<HyperedgeId>,
  queryTokens: readonly string[],
  w: RetrievalViewWeights,
  acc: GraphAccum
): void {
  const entityCount = ego.entities.length;
  for (let i = 0; i < ego.hyperedges.length; i++) {
    const hyp = ego.hyperedges[i];
    const hNode = entityCount + i;
    const isCue = matchedCueSet.has(hyp.id);
    const qOverlap = fastTextOverlap(queryTokens, `${hyp.trigger} ${hyp.summary}`);
    const quality = hyp.beliefMean * (1 - hyp.beliefVariance);
    for (const cid of hyp.evidenceClaimIds) {
      acc.provByNode[hNode].add(cid);
    }

    for (const role of hyp.roles) {
      const eNode = entityIdx.get(role.entityId);
      if (eNode === undefined) continue;
      const ve = w.entity * 0.75;
      const vc = (role.role === 'cause' || role.role === 'outcome' ? 1.0 : 0.2) * w.causal;
      const vt =
        (hyp.temporal.eventDate !== null || hyp.lifecycle === 'upcoming' ? 0.8 : 0.25) * w.temporal;
      const vs = (qOverlap > 0 ? 0.9 : 0.2) * w.semantic;
      const vq = (isCue ? 1.6 : 0.1) * w.cue;
      const weight = (ve + vc + vt + vs + vq) * quality;
      if (weight <= 0) continue;
      addDirected(acc, eNode, hNode, weight);
      addDirected(acc, hNode, eNode, weight * 0.65);
      addViewMass(acc, hNode, [
        ve * quality,
        vc * quality,
        vt * quality,
        vs * quality,
        vq * quality,
      ]);
      const half = quality * 0.5;
      addViewMass(acc, eNode, [ve * half, vc * half, vt * half, vs * half, vq * half]);
      acc.activeEdgeLinks++;
    }
    linkCausalNeighbors(acc, hNode, hyp.causalPrevIds, hypIdx, w, quality, false);
    linkCausalNeighbors(acc, hNode, hyp.causalNextIds, hypIdx, w, quality, true);
  }
}

function buildTeleportVector(
  ego: LoadedEgoGraph,
  entityIdx: ReadonlyMap<EntityId, number>,
  matchedCueSet: ReadonlySet<HyperedgeId>,
  queryTokens: readonly string[],
  seedList: readonly EntityId[],
  w: RetrievalViewWeights
): Float64Array {
  const entityCount = ego.entities.length;
  const hypCount = ego.hyperedges.length;
  const nodeCount = entityCount + hypCount;
  const teleport = new Float64Array(nodeCount);

  for (const sid of seedList) {
    const idx = entityIdx.get(sid);
    if (idx !== undefined) teleport[idx] += 1.0;
  }
  for (let i = 0; i < entityCount; i++) {
    const overlap = fastEntityOverlap(queryTokens, ego.entities[i]);
    if (overlap > 0) teleport[i] += overlap * (1.2 + w.entity + w.semantic);
  }
  for (let i = 0; i < hypCount; i++) {
    const hyp = ego.hyperedges[i];
    const hNode = entityCount + i;
    if (matchedCueSet.has(hyp.id)) teleport[hNode] += 0.35 + 1.65 * w.cue;
    const overlap = fastTextOverlap(queryTokens, `${hyp.trigger} ${hyp.summary}`);
    if (overlap > 0) teleport[hNode] += overlap * (0.8 + w.semantic + w.temporal);
  }

  let pSum = 0;
  for (let i = 0; i < nodeCount; i++) pSum += teleport[i];
  if (pSum <= 0 && nodeCount > 0) {
    for (let i = 0; i < entityCount; i++) {
      teleport[i] = ego.entities[i].salience.baseImportance + 0.1;
      pSum += teleport[i];
    }
    for (let i = 0; i < hypCount; i++) {
      teleport[entityCount + i] = 0.1;
      pSum += 0.1;
    }
  }
  if (pSum > 0) for (let i = 0; i < nodeCount; i++) teleport[i] /= pSum;
  return teleport;
}

export function buildIndexedPprGraph(
  ego: LoadedEgoGraph,
  viewWeights: RetrievalViewWeights,
  query: string,
  seedList: readonly EntityId[]
): IndexedPprGraph {
  const queryTokens = tokenizeQuery(query);
  const asOfMs = Date.parse(ego.asOfIso);
  const entityCount = ego.entities.length;
  const hypCount = ego.hyperedges.length;
  const nodeCount = entityCount + hypCount;

  const entityIdx = new Map<EntityId, number>();
  for (let i = 0; i < entityCount; i++) entityIdx.set(ego.entities[i].id, i);
  const hypIdx = new Map<HyperedgeId, number>();
  for (let i = 0; i < hypCount; i++) hypIdx.set(ego.hyperedges[i].id, entityCount + i);

  const matchedCueHyperedges: EgoSnapshotHyperedge[] = [];
  const matchedCueSet = new Set<HyperedgeId>();
  for (let i = 0; i < hypCount; i++) {
    const hyp = ego.hyperedges[i];
    if (isCueTriggerMatched(hyp, queryTokens, asOfMs)) {
      matchedCueHyperedges.push(hyp);
      matchedCueSet.add(hyp.id);
    }
  }

  const acc: GraphAccum = {
    outNeighbors: Array.from({ length: nodeCount }, () => []),
    outWeights: Array.from({ length: nodeCount }, () => []),
    outSum: new Float64Array(nodeCount),
    viewMass: new Float64Array(nodeCount * 5),
    provByNode: Array.from({ length: nodeCount }, () => new Set<string>()),
    activeEdgeLinks: 0,
  };

  populateBinaryEdges(ego, entityIdx, viewWeights, acc);
  populateHyperedgeLinks(ego, entityIdx, hypIdx, matchedCueSet, queryTokens, viewWeights, acc);
  const teleport = buildTeleportVector(
    ego,
    entityIdx,
    matchedCueSet,
    queryTokens,
    seedList,
    viewWeights
  );
  return {
    nodeCount,
    entityCount,
    hypCount,
    entityIdx,
    hypIdx,
    ...acc,
    teleport,
    matchedCueHyperedges,
  };
}
