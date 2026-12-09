/**
 * Pure domain contracts for PR 5.3 Predictive Forward Model, Moment Radar,
 * and Closed-Loop Outcome Calibrator.
 *
 * Structurally compatible with PR 2.2 `OntologyEntity`, `OntologyEdge`,
 * `OntologyHyperedge`, and `OntologyPrediction` without cross-context runtime imports.
 *
 * @module intelligence/prediction/types
 */

export const PREDICTION_SCHEMA_VERSION = 2 as const;

export type PredictionDomain =
  'general' | 'people' | 'dates' | 'health' | 'money' | 'practice' | 'work';

export type PredictionSensitivityTier =
  'ordinary' | 'let_them_lead' | 'private_sensitive' | 'crisis_locked' | 'minor_held';

export type RadarPredictionKind = 'Anticipation' | 'Risk' | 'Opportunity' | 'Prediction';
export type RadarPredictionHorizon = 'immediate' | 'near_term' | 'medium_term' | 'long_arc';

export type RadarTerminalStatus =
  | 'confirmed'
  | 'partially_confirmed'
  | 'falsified'
  | 'prevented_by_intervention'
  | 'expired'
  | 'dismissed_by_user';

export type RadarPredictionStatus =
  'active' | 'surfaced_in_call' | 'dispatched_outreach' | RadarTerminalStatus;

export type RadarInterventionChannel =
  | 'in_call_opener'
  | 'in_call_when_relevant'
  | 'proactive_text'
  | 'proactive_push'
  | 'morning_brief'
  | 'prep_artifact';

export type RadarPersonaId =
  | 'ferni'
  | 'maya-santos'
  | 'peter-john'
  | 'alex-chen'
  | 'jordan-taylor'
  | 'nayan-patel'
  | 'joel-dickson'
  | 'peter-lynch'
  | 'john-bogle';

export type RadarCallerReaction = 'helpful' | 'neutral' | 'unhelpful' | 'too_much';

export type BeliefCalibrationBucket =
  'direct_confirmed' | 'direct_single' | 'corroborated_inferred' | 'single_inferred' | 'contested';

export interface PredictionBelief {
  readonly mean: number;
  readonly variance: number;
  readonly observationCount: number;
  readonly calibrationBucket: BeliefCalibrationBucket;
}

export interface PredictionWindow {
  readonly startAt: string;
  readonly endAt: string;
}

export interface RadarIntervention {
  readonly channel: RadarInterventionChannel;
  readonly ownerPersonaId: RadarPersonaId;
  readonly framingHint: string;
  readonly optimalWindow: PredictionWindow;
  readonly urgency: number;
  readonly expectedValue: number;
  readonly requiresFocusClear: boolean;
}

export interface RadarPredictionOutcome {
  readonly resolvedAt: string;
  readonly outcome: RadarTerminalStatus;
  readonly realizedScore: number | null;
  readonly brierError: number | null;
  readonly evidenceClaimIds: readonly string[];
  readonly evidenceSessionId: string | null;
  readonly callerReaction?: RadarCallerReaction;
}

/** PR 2.2-compatible `OntologyPrediction` output record emitted by Moment Radar. */
export interface RadarPredictionRecord {
  readonly v: typeof PREDICTION_SCHEMA_VERSION;
  readonly id: string;
  readonly userId: string;
  readonly kind: RadarPredictionKind;
  readonly horizon: RadarPredictionHorizon;
  readonly summary: string;
  readonly rationale: string;
  readonly targetEntityIds: readonly string[];
  readonly targetHyperedgeIds: readonly string[];
  readonly evidenceClaimIds: readonly string[];
  readonly causalEdgeIds: readonly string[];
  readonly dreamRunId: string | null;
  readonly confidence: number;
  readonly belief: PredictionBelief;
  readonly targetWindow: PredictionWindow;
  readonly intervention: RadarIntervention;
  readonly status: RadarPredictionStatus;
  readonly outcome: RadarPredictionOutcome | null;
  readonly domain: PredictionDomain;
  readonly sensitivity: PredictionSensitivityTier;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly forgottenAt: string | null;
}

export interface RadarEntityInput {
  readonly id: string;
  readonly type: string;
  readonly canonicalName: string;
  readonly domain: PredictionDomain;
  readonly sensitivity: PredictionSensitivityTier;
  readonly forgottenAt: string | null;
  readonly mergedIntoId: string | null;
}

export interface RadarEdgeInput {
  readonly id: string;
  readonly fromId: string;
  readonly toId: string;
  readonly predicate: string;
  readonly views: readonly string[];
  readonly temporal: {
    readonly validFrom: string | null;
    readonly validTo: string | null;
    readonly supersededAt?: string | null;
    readonly invalidatedAt?: string | null;
  };
  readonly strength: number;
  readonly belief: PredictionBelief;
  readonly valence?: number;
  readonly domain: PredictionDomain;
  readonly sensitivity: PredictionSensitivityTier;
  readonly supportingClaimIds: readonly string[];
  readonly forgottenAt: string | null;
}

export interface RadarCueTriggerInput {
  readonly kind:
    | 'date_before'
    | 'date_after'
    | 'event_completed'
    | 'next_call'
    | 'place_arrival'
    | 'topic_mentioned';
  readonly fireAt: string | null;
  readonly leadDays?: number;
  readonly firedAt: string | null;
  readonly cancelledAt: string | null;
}

export interface RadarHyperedgeInput {
  readonly id: string;
  readonly trigger: string;
  readonly summary: string;
  readonly roles: readonly { readonly role: string; readonly entityId: string }[];
  readonly temporal: {
    readonly validFrom: string | null;
    readonly validTo: string | null;
    readonly supersededAt?: string | null;
    readonly invalidatedAt?: string | null;
  };
  readonly lifecycle: 'planned' | 'upcoming' | 'ongoing' | 'happened' | 'cancelled' | 'postponed';
  readonly affect: { readonly valence: number; readonly arousal: number };
  readonly cueTrigger?: RadarCueTriggerInput;
  readonly evidenceClaimIds: readonly string[];
  readonly domain: PredictionDomain;
  readonly sensitivity: PredictionSensitivityTier;
  readonly belief: PredictionBelief;
  readonly forgottenAt: string | null;
}

export interface RadarFerniPromiseInput {
  readonly id: string;
  readonly summary: string;
  readonly dueAt: string | null;
  readonly domain: PredictionDomain;
  readonly sensitivity: PredictionSensitivityTier;
  readonly entityIds?: readonly string[];
  readonly evidenceClaimIds: readonly string[];
  readonly belief: PredictionBelief;
  readonly fulfilledAt: string | null;
  readonly forgottenAt: string | null;
}

export interface RadarGoalProgressInput {
  readonly id: string;
  readonly entityId: string;
  readonly summary: string;
  readonly domain: PredictionDomain;
  readonly sensitivity: PredictionSensitivityTier;
  readonly progress: number;
  readonly doneCount: number;
  readonly slippedCount: number;
  readonly daysSinceProgress: number;
  readonly evidenceClaimIds: readonly string[];
  readonly belief: PredictionBelief;
  readonly forgottenAt: string | null;
}

export interface RadarTensionSignalInput {
  readonly id: string;
  readonly summary: string;
  readonly entityIds: readonly string[];
  readonly domain: PredictionDomain;
  readonly sensitivity: PredictionSensitivityTier;
  readonly severity: number;
  readonly evidenceClaimIds: readonly string[];
  readonly belief: PredictionBelief;
  readonly forgottenAt: string | null;
}

export interface RadarStreakSignalInput {
  readonly id: string;
  readonly entityId: string;
  readonly summary: string;
  readonly domain: PredictionDomain;
  readonly sensitivity: PredictionSensitivityTier;
  readonly consecutiveCompletions: number;
  readonly evidenceClaimIds: readonly string[];
  readonly belief: PredictionBelief;
  readonly forgottenAt: string | null;
}

export type PredictionResolutionOutcome =
  'occurred' | 'averted' | 'missed' | 'dismissed' | 'expired';

export interface CalibrationObservation {
  readonly predictionId: string;
  readonly predictedProbability: number;
  readonly outcome: PredictionResolutionOutcome;
  readonly realizedScore: number;
  readonly resolvedAt: string;
  readonly kind?: RadarPredictionKind;
}

export interface CalibrationBucket {
  readonly bucketIndex: number;
  readonly lowerBound: number;
  readonly upperBound: number;
  readonly count: number;
  readonly meanPredicted: number;
  readonly empiricalRate: number;
  readonly gap: number;
}

export interface PlattParameters {
  readonly slope: number;
  readonly intercept: number;
  readonly fittedSamples: number;
  readonly brierBefore: number;
  readonly brierAfter: number;
}

export interface CalibrationReport {
  readonly totalObservations: number;
  readonly scoredObservations: number;
  readonly brierScore: number;
  readonly buckets: readonly CalibrationBucket[];
  readonly platt: PlattParameters;
}
