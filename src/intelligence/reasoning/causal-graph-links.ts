/**
 * Causal & temporal graph types, link hygiene, and extraction helpers for `causal-reasoner.ts`.
 *
 * Strictly filters out forgotten, superseded, retracted, and invalidated edges and
 * cancelled/expired hyperedges before any traversal or counterfactual simulation runs.
 * Pure domain module: zero Firestore or vendor SDK imports.
 *
 * @module intelligence/reasoning/causal-graph-links
 */

import type { Env } from '../../config/env-flag.js';
import { clamp01, round4, type CausalEdgeRecord, type CausalHyperedgeRecord } from './types.js';

export type CausalDirection = 'downstream' | 'upstream' | 'both';

export interface CausalPathStep {
  readonly fromEntityId: string;
  readonly toEntityId: string;
  readonly edgeId: string | null;
  readonly hyperedgeId: string | null;
  readonly predicate: string;
  readonly polarity: 1 | -1;
  readonly strength: number;
  readonly lagDays: number;
  readonly modifiableByCaller: boolean;
  readonly supportingClaimIds: readonly string[];
}

export interface CausalPath {
  readonly sourceEntityId: string;
  readonly targetEntityId: string;
  readonly direction: 'downstream' | 'upstream';
  readonly hops: number;
  readonly netPolarity: 1 | -1;
  readonly confidence: number;
  readonly totalLagDays: number;
  readonly steps: readonly CausalPathStep[];
}

export interface CausalTraversalInput {
  readonly startEntityId: string;
  readonly edges: readonly CausalEdgeRecord[];
  readonly hyperedges?: readonly CausalHyperedgeRecord[];
  readonly direction?: CausalDirection;
  readonly maxHops?: number;
  readonly minConfidence?: number;
  readonly nowIso?: string;
  readonly env?: Env;
}

export interface CausalTraversalResult {
  readonly enabled: boolean;
  readonly startEntityId: string;
  readonly paths: readonly CausalPath[];
  readonly excludedEdgeCount: number;
  readonly excludedHyperedgeCount: number;
}

export interface CounterfactualEffect {
  readonly entityId: string;
  readonly direction: 'downstream' | 'upstream';
  readonly expectedDelta: number;
  readonly netDirection: 'increase' | 'decrease';
  readonly confidence: number;
  readonly minHops: number;
  readonly lagWindowDays: { readonly minDays: number; readonly maxDays: number };
  readonly supportingEdgeIds: readonly string[];
  readonly supportingHyperedgeIds: readonly string[];
  readonly provenanceClaimIds: readonly string[];
  readonly epistemicFraming: 'hypothesized';
}

export interface ModifiableLever {
  readonly entityId: string;
  readonly edgeId: string;
  readonly polarity: 1 | -1;
  readonly confidence: number;
  readonly lagDays: number;
}

export interface CounterfactualSimulationInput {
  readonly sourceEntityId: string;
  readonly delta: number;
  readonly edges: readonly CausalEdgeRecord[];
  readonly hyperedges?: readonly CausalHyperedgeRecord[];
  readonly direction?: CausalDirection;
  readonly maxHops?: number;
  readonly minConfidence?: number;
  readonly nowIso?: string;
  readonly env?: Env;
}

export interface CounterfactualSimulationResult {
  readonly enabled: boolean;
  readonly sourceEntityId: string;
  readonly delta: number;
  readonly effects: readonly CounterfactualEffect[];
  readonly modifiableLevers: readonly ModifiableLever[];
  readonly excludedEdgeCount: number;
  readonly excludedHyperedgeCount: number;
  readonly epistemicFraming: 'hypothesized';
}

export interface InternalCausalLink {
  readonly fromId: string;
  readonly toId: string;
  readonly edgeId: string | null;
  readonly hyperedgeId: string | null;
  readonly predicate: string;
  readonly polarity: 1 | -1;
  readonly strength: number;
  readonly beliefFactor: number;
  readonly lagDays: number;
  readonly modifiableByCaller: boolean;
  readonly claimIds: readonly string[];
}

export interface ExtractedCausalLinks {
  readonly links: readonly InternalCausalLink[];
  readonly excludedEdgeCount: number;
  readonly excludedHyperedgeCount: number;
}

const EXCLUDED_EPISTEMIC = new Set(['retracted', 'superseded', 'quarantined']);
const NEGATIVE_PREDICATES = new Set(['blocks', 'mitigates']);

function hasCausalOrTemporalView(edge: CausalEdgeRecord): boolean {
  if (edge.view === 'causal' || edge.view === 'temporal') return true;
  return edge.views.includes('causal') || edge.views.includes('temporal');
}

/** True iff the edge is non-forgotten, non-superseded, non-retracted, non-invalidated, and not expired. */
export function isEpistemicallyActiveEdge(edge: CausalEdgeRecord, nowMs: number): boolean {
  if (edge.forgottenAt !== null) return false;
  if (edge.temporal.supersededAt !== null) return false;
  if (edge.retractedAt != null || edge.invalidatedAt != null) return false;
  if (edge.epistemicState !== undefined && EXCLUDED_EPISTEMIC.has(edge.epistemicState))
    return false;
  if (edge.temporal.validTo !== null) {
    const validToMs = Date.parse(edge.temporal.validTo);
    if (!Number.isNaN(validToMs) && validToMs <= nowMs) return false;
  }
  return true;
}

/** True iff the edge is active, non-forgotten, non-retracted, non-invalidated, and causal/temporal. */
export function isActiveCausalEdge(edge: CausalEdgeRecord, nowMs: number): boolean {
  return hasCausalOrTemporalView(edge) && isEpistemicallyActiveEdge(edge, nowMs);
}

/** True iff the hyperedge is active, non-forgotten, non-cancelled, and non-invalidated. */
export function isActiveCausalHyperedge(h: CausalHyperedgeRecord, nowMs: number): boolean {
  if (h.forgottenAt !== null || h.temporal.supersededAt !== null) return false;
  if (h.lifecycle === 'cancelled') return false;
  if (h.temporal.validTo !== null) {
    const validToMs = Date.parse(h.temporal.validTo);
    if (!Number.isNaN(validToMs) && validToMs <= nowMs) return false;
  }
  return true;
}

function resolvePolarity(edge: CausalEdgeRecord): 1 | -1 {
  if (edge.causalPolarity === 'negative' || edge.causalPolarity === -1) return -1;
  if (edge.causalPolarity === 'positive' || edge.causalPolarity === 1) return 1;
  if (NEGATIVE_PREDICATES.has(edge.predicate)) return -1;
  if (edge.predicate === 'correlates_with') return edge.valence < 0 ? -1 : 1;
  return 1;
}

function resolveLagDays(edge: CausalEdgeRecord): number {
  if (typeof edge.lagDays === 'number' && Number.isFinite(edge.lagDays) && edge.lagDays >= 0) {
    return edge.lagDays;
  }
  const hours = edge.causalMeta?.lagHours;
  return typeof hours === 'number' && Number.isFinite(hours) && hours >= 0 ? round4(hours / 24) : 0;
}

/** Filters active edges & hyperedges into normalized directed causal links. */
export function extractCausalLinks(
  edges: readonly CausalEdgeRecord[],
  hyperedges: readonly CausalHyperedgeRecord[],
  nowMs: number
): ExtractedCausalLinks {
  const links: InternalCausalLink[] = [];
  let excludedEdgeCount = 0;
  let excludedHyperedgeCount = 0;

  for (const edge of edges) {
    if (!isActiveCausalEdge(edge, nowMs)) {
      excludedEdgeCount++;
      continue;
    }
    const strength = clamp01(edge.causalStrength ?? edge.strength);
    const beliefFactor = clamp01(edge.belief.mean * (1 - clamp01(edge.belief.variance)));
    links.push({
      fromId: edge.sourceId,
      toId: edge.targetId,
      edgeId: edge.id,
      hyperedgeId: null,
      predicate: edge.predicate,
      polarity: resolvePolarity(edge),
      strength,
      beliefFactor,
      lagDays: resolveLagDays(edge),
      modifiableByCaller: edge.causalMeta?.modifiableByCaller ?? false,
      claimIds: edge.supportingClaimIds,
    });
  }

  for (const h of hyperedges) {
    if (!isActiveCausalHyperedge(h, nowMs)) {
      excludedHyperedgeCount++;
      continue;
    }
    const causes = h.roles.filter((r) => r.role === 'cause');
    const outcomes = h.roles.filter((r) => r.role === 'outcome' || r.role === 'affected_goal');
    if (causes.length === 0 || outcomes.length === 0) continue;
    const beliefFactor = clamp01(h.belief.mean * (1 - clamp01(h.belief.variance)));
    const polarity: 1 | -1 = h.affect.valence < 0 ? -1 : 1;
    for (const c of causes) {
      for (const o of outcomes) {
        if (c.entityId === o.entityId) continue;
        links.push({
          fromId: c.entityId,
          toId: o.entityId,
          edgeId: null,
          hyperedgeId: h.id,
          predicate: 'hyperedge_cause',
          polarity,
          strength: clamp01(0.5 + 0.5 * clamp01(h.affect.intensity)),
          beliefFactor,
          lagDays: 0,
          modifiableByCaller: false,
          claimIds: h.evidenceClaimIds,
        });
      }
    }
  }

  return { links, excludedEdgeCount, excludedHyperedgeCount };
}
