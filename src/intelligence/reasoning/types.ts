/**
 * Pure domain types and feature-flag helpers for Wave 5 Superintelligence Reasoning
 * (PR 5.2: Personal Causal Graph, BDI Goal-Value-Action Drift, Coaching State Tracker,
 * and Receptivity-Gated Active Epistemic Curiosity).
 *
 * Clean Architecture boundary: pure L3:understanding domain module with zero Firestore,
 * vendor SDK, safety-module, or upward L4 imports. Structurally compatible with
 * PR 2.1/2.2 `OntologyEntity`, `OntologyEdge`, `OntologyHyperedge`, and `OntologyTopic`.
 *
 * @module intelligence/reasoning/types
 */

import { flagOn, type Env } from '../../config/env-flag.js';

export type ReasoningGraphView = 'entity' | 'temporal' | 'causal' | 'semantic' | 'volitional';

export type ReasoningSensitivityTier =
  'ordinary' | 'let_them_lead' | 'private_sensitive' | 'crisis_locked' | 'minor_held';

export type ReasoningEpistemicState =
  | 'asserted'
  | 'corroborated'
  | 'hypothesized'
  | 'contested'
  | 'superseded'
  | 'retracted'
  | 'quarantined';

export interface ReasoningTemporalWindow {
  readonly validFrom: string | null;
  readonly validTo: string | null;
  readonly eventDate: string | null;
  readonly recordedAt: string;
  readonly supersededAt: string | null;
  readonly lastConfirmedAt: string;
  readonly callerTimeZone: string | null;
  readonly temporalCertainty: 'exact' | 'approximate' | 'inferred' | 'unbounded';
}

export interface ReasoningBeliefPosterior {
  readonly mean: number;
  readonly variance: number;
  readonly observationCount: number;
  readonly calibrationBucket:
    | 'direct_confirmed'
    | 'direct_single'
    | 'corroborated_inferred'
    | 'single_inferred'
    | 'contested';
}

export interface ReasoningEdgeCausalMeta {
  readonly mechanism: string;
  readonly lagHours: number | null;
  readonly modifiableByCaller: boolean;
  readonly evidenceCount: number;
}

/**
 * Structurally compatible with PR 2.2 `OntologyEdge` while also accepting optional
 * explicit causal shorthand fields (`view`, `causalPolarity`, `causalStrength`, `lagDays`).
 */
export interface CausalEdgeRecord {
  readonly id: string;
  readonly sourceId: string;
  readonly targetId: string;
  readonly predicate: string;
  readonly views: readonly ReasoningGraphView[];
  readonly view?: ReasoningGraphView;
  readonly temporal: ReasoningTemporalWindow;
  readonly strength: number;
  readonly causalStrength?: number;
  readonly causalPolarity?: 'positive' | 'negative' | 1 | -1;
  readonly lagDays?: number | null;
  readonly belief: ReasoningBeliefPosterior;
  readonly valence: number;
  readonly causalMeta?: ReasoningEdgeCausalMeta;
  readonly sensitivity: ReasoningSensitivityTier;
  readonly supportingClaimIds: readonly string[];
  readonly forgottenAt: string | null;
  readonly retractedAt?: string | null;
  readonly invalidatedAt?: string | null;
  readonly epistemicState?: ReasoningEpistemicState;
}

export interface HyperedgeRoleRecord {
  readonly role: string;
  readonly entityId: string;
  readonly note?: string;
}

/** Structurally compatible with PR 2.2 `OntologyHyperedge`. */
export interface CausalHyperedgeRecord {
  readonly id: string;
  readonly trigger: string;
  readonly summary: string;
  readonly roles: readonly HyperedgeRoleRecord[];
  readonly temporal: ReasoningTemporalWindow;
  readonly lifecycle: 'planned' | 'upcoming' | 'ongoing' | 'happened' | 'cancelled' | 'postponed';
  readonly affect: {
    readonly primaryEmotion: string | null;
    readonly valence: number;
    readonly intensity: number;
  };
  readonly evidenceClaimIds: readonly string[];
  readonly sensitivity: ReasoningSensitivityTier;
  readonly belief: ReasoningBeliefPosterior;
  readonly forgottenAt: string | null;
}

/** Structurally compatible with PR 2.1 `OntologyEntity`. */
export interface ReasoningEntityRecord {
  readonly id: string;
  readonly type: string;
  readonly canonicalName: string;
  readonly domains: readonly string[];
  readonly sensitivity: ReasoningSensitivityTier;
  readonly salience: {
    readonly baseImportance: number;
    readonly emotionalWeight: number;
    readonly stabilityDays: number;
    readonly lastActivatedAt: string;
    readonly mentionCount: number;
    readonly recallCount: number;
  };
  readonly mergedIntoId: string | null;
  readonly forgottenAt: string | null;
}

/** Structurally compatible with PR 2.2 `OntologyTopic`. */
export interface ReasoningTopicRecord {
  readonly id: string;
  readonly slug: string;
  readonly label: string;
  readonly domain: string;
  readonly sensitivity: ReasoningSensitivityTier;
  readonly salience: {
    readonly score: number;
    readonly velocity: number;
    readonly halfLifeDays: number;
    readonly callsMentioned10: number;
    readonly lastMentionedAt: string;
  };
  readonly callerAvoidance: {
    readonly avoided: boolean;
    readonly how: string | null;
    readonly setAt: string | null;
  };
  readonly forgottenAt: string | null;
}

/**
 * Pure boolean/state safety signals injected from orchestration (no imports from
 * `src/services/safety/` or crisis-lane modules).
 */
export interface ReasoningSafetyContext {
  readonly crisisActive?: boolean;
  readonly minorHoldActive?: boolean;
  readonly distressLevel?: number;
  readonly callerAvoidedTopics?: readonly string[];
}

/** Structurally compatible with `GuidanceNote` in `context-packet/guidance-ranker.ts`. */
export interface ReasoningGuidanceNote {
  readonly id: string;
  readonly kind: 'director' | 'style';
  readonly source: string;
  readonly text: string;
  readonly axes?: Readonly<Record<string, 1 | -1>>;
}

export type DesireKind = 'goal' | 'value' | 'milestone';
export type DriftPosture = 'gentle_reflection' | 'wrosch_disengagement' | 'hold_off';

export interface BdiDesireRecord {
  readonly entityId: string;
  readonly kind: DesireKind;
  readonly priority: number;
  readonly claimIds: readonly string[];
  readonly belief: ReasoningBeliefPosterior;
  readonly temporal: ReasoningTemporalWindow;
  readonly sensitivity: ReasoningSensitivityTier;
  readonly forgottenAt: string | null;
  readonly epistemicState?: ReasoningEpistemicState;
}

export interface BdiActionObservation {
  readonly claimId: string;
  readonly targetDesireEntityId: string;
  readonly outcome: 'aligned' | 'slipped' | 'conflicting';
  readonly weight?: number;
  readonly observedAt: string;
  readonly belief: ReasoningBeliefPosterior;
  readonly forgottenAt: string | null;
  readonly epistemicState?: ReasoningEpistemicState;
}

export function causalBdiEnabled(env: Env = process.env): boolean {
  return flagOn('ONTOLOGY_CAUSAL_BDI', env);
}

export function coachingStateTrackerEnabled(env: Env = process.env): boolean {
  return flagOn('COACHING_STATE_TRACKER', env);
}

export function activeCuriosityEnabled(env: Env = process.env): boolean {
  return flagOn('ACTIVE_CURIOSITY', env);
}

export function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
}

export function clampUnit(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(-1, Math.min(1, value));
}

export function round4(value: number): number {
  return Math.round(value * 10_000) / 10_000;
}
