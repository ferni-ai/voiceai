/**
 * Reciprocal Rank Fusion (RRF) for multi-view PPR + Vertex dense + BM25 lexical
 * ranked candidates (PR 4.1, Wave 4).
 *
 * Preserves exact attribution/provenance IDs and per-view PPR breakdown with
 * deterministic tie-breaking. Pure module: zero Firestore or vendor SDK imports.
 *
 * @module memory/ontology/retrieval/rrf-fusion
 */

import type { OntologyDomain } from '../domain/primitives.js';
import type { RetrievalViewWeights } from './intent-router.js';
import type { PprItemType, PprRankedItem } from './multi-view-ppr.js';

export const DEFAULT_RRF_K = 60;

export interface ExternalRankedCandidate {
  readonly id: string;
  readonly score: number;
  readonly itemType?: PprItemType | 'claim' | 'episode';
  readonly label?: string;
  readonly domain?: OntologyDomain;
  readonly provenanceIds?: readonly string[];
}

export interface RrfSourceContribution {
  readonly rank: number;
  readonly rrfScore: number;
  readonly rawScore: number;
}

export interface FusedRetrievalItem {
  readonly id: string;
  readonly itemType: PprItemType | 'claim' | 'episode';
  readonly label: string;
  readonly fusedScore: number;
  readonly rank: number;
  readonly sources: readonly string[];
  readonly sourceContributions: Readonly<Record<string, RrfSourceContribution>>;
  readonly provenanceIds: readonly string[];
  readonly viewContributions?: RetrievalViewWeights;
  readonly domain?: OntologyDomain;
  readonly hopDistance?: number;
}

export interface RrfFusionOptions {
  readonly k?: number;
  readonly topK?: number;
  readonly weights?: {
    readonly ppr?: number;
    readonly dense?: number;
    readonly lexical?: number;
  };
}

interface MutableEntry {
  id: string;
  itemType: PprItemType | 'claim' | 'episode';
  label: string;
  fusedScore: number;
  sources: string[];
  sourceContributions: Record<string, RrfSourceContribution>;
  provenanceSet: Set<string>;
  viewContributions?: RetrievalViewWeights;
  domain?: OntologyDomain;
  hopDistance?: number;
}

function addRankedList(
  table: Map<string, MutableEntry>,
  sourceName: string,
  weight: number,
  k: number,
  items: ReadonlyArray<{
    readonly id: string;
    readonly score: number;
    readonly itemType: PprItemType | 'claim' | 'episode';
    readonly label: string;
    readonly provenanceIds: readonly string[];
    readonly viewContributions?: RetrievalViewWeights;
    readonly domain?: OntologyDomain;
    readonly hopDistance?: number;
  }>
): void {
  if (weight <= 0 || items.length === 0) return;
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    const rank = i + 1;
    const rrfScore = weight / (k + rank);
    let entry = table.get(item.id);
    if (!entry) {
      entry = {
        id: item.id,
        itemType: item.itemType,
        label: item.label,
        fusedScore: 0,
        sources: [],
        sourceContributions: {},
        provenanceSet: new Set<string>(),
        viewContributions: item.viewContributions,
        domain: item.domain,
        hopDistance: item.hopDistance,
      };
      table.set(item.id, entry);
    } else {
      if (!entry.viewContributions && item.viewContributions) {
        entry.viewContributions = item.viewContributions;
      }
      if (!entry.domain && item.domain) entry.domain = item.domain;
      if (entry.hopDistance === undefined && item.hopDistance !== undefined) {
        entry.hopDistance = item.hopDistance;
      }
    }
    if (!(sourceName in entry.sourceContributions)) {
      entry.sources.push(sourceName);
      entry.sourceContributions[sourceName] = { rank, rrfScore, rawScore: item.score };
      entry.fusedScore += rrfScore;
    }
    for (const provId of item.provenanceIds) {
      if (provId) entry.provenanceSet.add(provId);
    }
  }
}

/**
 * Fuses multi-view PPR ranked items with external dense (Vertex) and lexical (BM25)
 * ranked candidates using Reciprocal Rank Fusion (`weight / (k + rank)`).
 */
export function fuseMultiViewRrf(
  pprItems: readonly PprRankedItem[],
  denseCandidates: readonly ExternalRankedCandidate[] = [],
  lexicalCandidates: readonly ExternalRankedCandidate[] = [],
  opts: RrfFusionOptions = {}
): FusedRetrievalItem[] {
  const k = opts.k !== undefined && opts.k > 0 ? opts.k : DEFAULT_RRF_K;
  const topK = opts.topK !== undefined && opts.topK > 0 ? Math.trunc(opts.topK) : 25;
  const pprWeight = opts.weights?.ppr ?? 1.0;
  const denseWeight = opts.weights?.dense ?? 0.85;
  const lexicalWeight = opts.weights?.lexical ?? 0.75;

  const table = new Map<string, MutableEntry>();

  addRankedList(
    table,
    'ego_ppr',
    pprWeight,
    k,
    pprItems.map((item) => ({
      id: item.id,
      score: item.score,
      itemType: item.itemType,
      label: item.label,
      provenanceIds: item.provenanceIds,
      viewContributions: item.viewContributions,
      domain: item.domain,
      hopDistance: item.hopDistance,
    }))
  );

  addRankedList(
    table,
    'dense_vertex',
    denseWeight,
    k,
    denseCandidates.map((cand) => ({
      id: cand.id,
      score: cand.score,
      itemType: cand.itemType ?? 'claim',
      label: cand.label ?? cand.id,
      provenanceIds: cand.provenanceIds ?? [],
      domain: cand.domain,
    }))
  );

  addRankedList(
    table,
    'lexical_bm25',
    lexicalWeight,
    k,
    lexicalCandidates.map((cand) => ({
      id: cand.id,
      score: cand.score,
      itemType: cand.itemType ?? 'claim',
      label: cand.label ?? cand.id,
      provenanceIds: cand.provenanceIds ?? [],
      domain: cand.domain,
    }))
  );

  const sorted = [...table.values()].sort(
    (a, b) =>
      b.fusedScore - a.fusedScore || b.sources.length - a.sources.length || a.id.localeCompare(b.id)
  );

  return sorted.slice(0, topK).map((entry, idx) => ({
    id: entry.id,
    itemType: entry.itemType,
    label: entry.label,
    fusedScore: entry.fusedScore,
    rank: idx + 1,
    sources: entry.sources,
    sourceContributions: entry.sourceContributions,
    provenanceIds: [...entry.provenanceSet].sort(),
    ...(entry.viewContributions ? { viewContributions: entry.viewContributions } : {}),
    ...(entry.domain ? { domain: entry.domain } : {}),
    ...(entry.hopDistance !== undefined ? { hopDistance: entry.hopDistance } : {}),
  }));
}
