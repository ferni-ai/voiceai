/**
 * BDI (Belief–Desire–Intention) Goal–Value–Action Drift Detector (PR 5.2).
 *
 * Detects misalignment between stated Desires/Values/Goals and observed
 * Actions/Intentions (behavioral claims, `conflicts_with`/`advances` edges,
 * and `OntologyHyperedge` episodes), emitting non-judgmental drift insights
 * with exact provenance claim IDs, confidence scores, and staleness bounds.
 *
 * @module intelligence/reasoning/bdi-drift-detector
 */

import type { Env } from '../../config/env-flag.js';
import { createLogger } from '../../utils/safe-logger.js';
import { isActiveCausalHyperedge, isEpistemicallyActiveEdge } from './causal-graph-links.js';
import {
  causalBdiEnabled,
  clamp01,
  round4,
  type BdiActionObservation,
  type BdiDesireRecord,
  type CausalEdgeRecord,
  type CausalHyperedgeRecord,
  type DesireKind,
  type DriftPosture,
  type ReasoningBeliefPosterior,
  type ReasoningEpistemicState,
  type ReasoningSafetyContext,
  type ReasoningSensitivityTier,
} from './types.js';

export type { BdiActionObservation, BdiDesireRecord, DesireKind, DriftPosture };

const log = createLogger({ module: 'reasoning-bdi-drift' });

export const DEFAULT_DRIFT_THRESHOLD = 0.65;
export const DEFAULT_STALENESS_MAX_DAYS = 60;
export const WROSCH_DISENGAGEMENT_DAYS = 21;

const MS_PER_DAY = 86_400_000;
const EXCLUDED_EPISTEMIC = new Set<ReasoningEpistemicState>([
  'retracted',
  'superseded',
  'quarantined',
]);
const SENSITIVE_HOLD_TIERS = new Set<ReasoningSensitivityTier>([
  'let_them_lead',
  'crisis_locked',
  'minor_held',
]);

export interface BdiDriftInsight {
  readonly desireEntityId: string;
  readonly desireKind: DesireKind;
  readonly driftScore: number;
  readonly confidence: number;
  readonly stalenessDays: number;
  readonly observationSpanDays: number;
  readonly alignedCount: number;
  readonly slippedOrConflictingCount: number;
  readonly provenanceClaimIds: readonly string[];
  readonly supportingEdgeIds: readonly string[];
  readonly supportingHyperedgeIds: readonly string[];
  readonly posture: DriftPosture;
  readonly suppressedForSafety: boolean;
  readonly epistemicFraming: 'noticed';
  readonly framingHint: string;
}

export interface BdiDriftDetectionInput {
  readonly desires: readonly BdiDesireRecord[];
  readonly actions: readonly BdiActionObservation[];
  readonly edges?: readonly CausalEdgeRecord[];
  readonly hyperedges?: readonly CausalHyperedgeRecord[];
  readonly nowIso?: string;
  readonly stalenessMaxDays?: number;
  readonly minDriftScore?: number;
  readonly safety?: ReasoningSafetyContext;
  readonly env?: Env;
}

export interface BdiDriftDetectionResult {
  readonly enabled: boolean;
  readonly insights: readonly BdiDriftInsight[];
  readonly evaluatedDesires: number;
  readonly skippedStaleCount: number;
  readonly skippedForgottenCount: number;
}

const FRAMING_HINTS: Readonly<Record<DriftPosture, string>> = {
  hold_off:
    'Hold back on pointing out goal-action gaps right now; stay present and let them set the pace.',
  wrosch_disengagement:
    'Gently check if this goal still fits what they want now, or if releasing or reshaping it would feel lighter.',
  gentle_reflection:
    'Wonder softly alongside them about what has been getting in the way lately, without judgment or pressure.',
};

function ageDays(iso: string, nowMs: number): number | null {
  const parsed = Date.parse(iso);
  return Number.isNaN(parsed) ? null : Math.max(0, (nowMs - parsed) / MS_PER_DAY);
}

function isDesireActive(d: BdiDesireRecord, nowMs: number): boolean {
  if (d.forgottenAt !== null || d.temporal.supersededAt !== null) return false;
  if (d.epistemicState && EXCLUDED_EPISTEMIC.has(d.epistemicState)) return false;
  if (d.temporal.validTo !== null) {
    const validToMs = Date.parse(d.temporal.validTo);
    if (!Number.isNaN(validToMs) && validToMs <= nowMs) return false;
  }
  return true;
}

function beliefQuality(b: ReasoningBeliefPosterior): number {
  return clamp01(b.mean * (1 - clamp01(b.variance)));
}

interface EvalCtx {
  readonly input: BdiDriftDetectionInput;
  readonly nowMs: number;
  readonly stalenessMaxDays: number;
  readonly minDriftScore: number;
  readonly globalSafetyHold: boolean;
}

function evaluateDesire(desire: BdiDesireRecord, ctx: EvalCtx): BdiDriftInsight | null {
  const { input, nowMs, stalenessMaxDays, minDriftScore, globalSafetyHold } = ctx;
  let alignedWeight = 0;
  let driftWeight = 0;
  let alignedCount = 0;
  let slippedCount = 0;
  const obsTimestamps: number[] = [];
  const beliefs: number[] = [beliefQuality(desire.belief)];
  const claimIds = new Set<string>(desire.claimIds);
  const edgeIds = new Set<string>();
  const hyperedgeIds = new Set<string>();

  for (const a of input.actions) {
    if (a.targetDesireEntityId !== desire.entityId || a.forgottenAt !== null) continue;
    if (a.epistemicState && EXCLUDED_EPISTEMIC.has(a.epistemicState)) continue;
    const obsAge = ageDays(a.observedAt, nowMs);
    if (obsAge === null || obsAge > stalenessMaxDays) continue;
    const w = Math.max(0.1, Math.min(2, a.weight ?? 1));
    obsTimestamps.push(Date.parse(a.observedAt));
    beliefs.push(beliefQuality(a.belief));
    claimIds.add(a.claimId);
    if (a.outcome === 'aligned') {
      alignedWeight += w;
      alignedCount++;
    } else {
      driftWeight += a.outcome === 'conflicting' ? w * 1.15 : w;
      slippedCount++;
    }
  }

  for (const e of input.edges ?? []) {
    if (!isEpistemicallyActiveEdge(e, nowMs)) continue;
    if (e.targetId !== desire.entityId && e.sourceId !== desire.entityId) continue;
    const eAge = ageDays(e.temporal.lastConfirmedAt, nowMs);
    if (eAge === null || eAge > stalenessMaxDays) continue;
    if (e.predicate === 'conflicts_with' || e.predicate === 'blocks') {
      driftWeight += clamp01(e.strength);
      slippedCount++;
    } else if (e.predicate === 'advances') {
      alignedWeight += clamp01(e.strength);
      alignedCount++;
    } else continue;
    edgeIds.add(e.id);
    obsTimestamps.push(Date.parse(e.temporal.lastConfirmedAt));
    beliefs.push(beliefQuality(e.belief));
    for (const cid of e.supportingClaimIds) claimIds.add(cid);
  }

  for (const h of input.hyperedges ?? []) {
    if (!isActiveCausalHyperedge(h, nowMs)) continue;
    if (!h.roles.some((r) => r.role === 'affected_goal' && r.entityId === desire.entityId))
      continue;
    const hAge = ageDays(h.temporal.lastConfirmedAt, nowMs);
    if (hAge === null || hAge > stalenessMaxDays) continue;
    hyperedgeIds.add(h.id);
    obsTimestamps.push(Date.parse(h.temporal.lastConfirmedAt));
    beliefs.push(beliefQuality(h.belief));
    for (const cid of h.evidenceClaimIds) claimIds.add(cid);
    const w = clamp01(0.5 + 0.5 * h.affect.intensity);
    if (h.affect.valence < -0.15) {
      driftWeight += w;
      slippedCount++;
    } else if (h.affect.valence > 0.15) {
      alignedWeight += w;
      alignedCount++;
    }
  }

  const totalWeight = alignedWeight + driftWeight;
  if (totalWeight <= 0 || slippedCount === 0) return null;
  const driftScore = round4(
    clamp01((driftWeight / totalWeight) * (0.65 + 0.35 * clamp01(desire.priority)))
  );
  if (driftScore < minDriftScore) return null;

  const newestObsMs = Math.max(...obsTimestamps);
  const oldestObsMs = Math.min(...obsTimestamps);
  const stalenessDays = round4(Math.max(0, (nowMs - newestObsMs) / MS_PER_DAY));
  const observationSpanDays = round4(Math.max(0, (newestObsMs - oldestObsMs) / MS_PER_DAY));
  const confidence = round4(
    clamp01(
      (beliefs.reduce((sum, v) => sum + v, 0) / beliefs.length) *
        Math.min(1, 0.5 + 0.15 * obsTimestamps.length)
    )
  );
  const suppressedForSafety = globalSafetyHold || SENSITIVE_HOLD_TIERS.has(desire.sensitivity);
  const posture: DriftPosture = suppressedForSafety
    ? 'hold_off'
    : driftScore >= 0.75 && observationSpanDays >= WROSCH_DISENGAGEMENT_DAYS
      ? 'wrosch_disengagement'
      : 'gentle_reflection';

  return {
    desireEntityId: desire.entityId,
    desireKind: desire.kind,
    driftScore,
    confidence,
    stalenessDays,
    observationSpanDays,
    alignedCount,
    slippedOrConflictingCount: slippedCount,
    provenanceClaimIds: [...claimIds].sort(),
    supportingEdgeIds: [...edgeIds].sort(),
    supportingHyperedgeIds: [...hyperedgeIds].sort(),
    posture,
    suppressedForSafety,
    epistemicFraming: 'noticed',
    framingHint: FRAMING_HINTS[posture],
  };
}

/** Detects non-judgmental BDI Goal-Value-Action drift with exact provenance and staleness bounds. */
export function detectBdiDrift(input: BdiDriftDetectionInput): BdiDriftDetectionResult {
  if (!causalBdiEnabled(input.env)) {
    return {
      enabled: false,
      insights: [],
      evaluatedDesires: 0,
      skippedStaleCount: 0,
      skippedForgottenCount: 0,
    };
  }

  const nowMs = input.nowIso ? Date.parse(input.nowIso) : Date.now();
  const stalenessMaxDays = Math.max(1, input.stalenessMaxDays ?? DEFAULT_STALENESS_MAX_DAYS);
  const minDriftScore = clamp01(input.minDriftScore ?? DEFAULT_DRIFT_THRESHOLD);
  const globalSafetyHold = Boolean(
    input.safety?.crisisActive ||
    input.safety?.minorHoldActive ||
    (input.safety?.distressLevel ?? 0) >= 0.7
  );

  const insights: BdiDriftInsight[] = [];
  let evaluatedDesires = 0;
  let skippedStaleCount = 0;
  let skippedForgottenCount = 0;

  for (const desire of input.desires) {
    if (!isDesireActive(desire, nowMs)) {
      skippedForgottenCount++;
      continue;
    }
    const dAge = ageDays(desire.temporal.lastConfirmedAt, nowMs);
    if (dAge === null || dAge > stalenessMaxDays) {
      skippedStaleCount++;
      continue;
    }
    evaluatedDesires++;
    const ctx: EvalCtx = { input, nowMs, stalenessMaxDays, minDriftScore, globalSafetyHold };
    const insight = evaluateDesire(desire, ctx);
    if (insight) insights.push(insight);
  }

  insights.sort((a, b) => b.driftScore - a.driftScore || b.confidence - a.confidence);
  log.info(
    {
      evaluatedDesires,
      driftCount: insights.length,
      skippedStaleCount,
      skippedForgottenCount,
      safetySuppressed: globalSafetyHold,
    },
    'BDI_DRIFT_EVALUATED'
  );
  return { enabled: true, insights, evaluatedDesires, skippedStaleCount, skippedForgottenCount };
}
