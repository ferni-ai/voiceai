/**
 * First-class predictive forward-model node (`OntologyPrediction`: Anticipation, Risk,
 * Opportunity, Prediction) with `RecommendedIntervention`, `PredictionOutcome`,
 * `confidence`, `evidenceClaimIds`, `targetWindow`, Brier calibration helper, and
 * strict runtime parser (Section 3.7 of Ferni Dynamic SOTA Ontology spec).
 *
 * Pure domain module: zero Firestore, vendor SDK, or env-flag imports.
 *
 * @module memory/ontology/domain/prediction
 */

import {
  ONTOLOGY_SCHEMA_VERSION,
  isIsoTimestamp,
  isOntologyDomain,
  isSensitivityTier,
  isValidOntologyId,
  parseBeliefPosterior,
  parseClaimId,
  parseEdgeId,
  parseEntityId,
  parseHyperedgeId,
  parsePredictionId,
  type BeliefPosterior,
  type ClaimId,
  type EdgeId,
  type EntityId,
  type HyperedgeId,
  type OntologyDomain,
  type PredictionId,
  type SensitivityTier,
} from './primitives.js';

export const PREDICTION_KINDS = ['Anticipation', 'Risk', 'Opportunity', 'Prediction'] as const;
export type PredictionKind = (typeof PREDICTION_KINDS)[number];
const KIND_SET: ReadonlySet<string> = new Set(PREDICTION_KINDS);
export const isPredictionKind = (v: unknown): v is PredictionKind =>
  typeof v === 'string' && KIND_SET.has(v);

export const PREDICTION_HORIZONS = ['immediate', 'near_term', 'medium_term', 'long_arc'] as const;
export type PredictionHorizon = (typeof PREDICTION_HORIZONS)[number];
const HORIZON_SET: ReadonlySet<string> = new Set(PREDICTION_HORIZONS);

export const TERMINAL_PREDICTION_STATUSES = [
  'confirmed',
  'partially_confirmed',
  'falsified',
  'prevented_by_intervention',
  'expired',
  'dismissed_by_user',
] as const;
export type TerminalPredictionStatus = (typeof TERMINAL_PREDICTION_STATUSES)[number];
const TERMINAL_STATUS_SET: ReadonlySet<string> = new Set(TERMINAL_PREDICTION_STATUSES);

export const PREDICTION_STATUSES = [
  'active',
  'surfaced_in_call',
  'dispatched_outreach',
  ...TERMINAL_PREDICTION_STATUSES,
] as const;
export type PredictionStatus = (typeof PREDICTION_STATUSES)[number];
const STATUS_SET: ReadonlySet<string> = new Set(PREDICTION_STATUSES);
export const isTerminalPredictionStatus = (s: PredictionStatus): s is TerminalPredictionStatus =>
  TERMINAL_STATUS_SET.has(s);

export const INTERVENTION_CHANNELS = [
  'in_call_opener',
  'in_call_when_relevant',
  'proactive_text',
  'proactive_push',
  'morning_brief',
  'prep_artifact',
] as const;
export type InterventionChannel = (typeof INTERVENTION_CHANNELS)[number];
const CHANNEL_SET: ReadonlySet<string> = new Set(INTERVENTION_CHANNELS);

export const ONTOLOGY_PERSONA_IDS = [
  'ferni',
  'maya-santos',
  'peter-john',
  'alex-chen',
  'jordan-taylor',
  'nayan-patel',
  'joel-dickson',
  'peter-lynch',
  'john-bogle',
] as const;
export type OntologyPersonaId = (typeof ONTOLOGY_PERSONA_IDS)[number];
const PERSONA_SET: ReadonlySet<string> = new Set(ONTOLOGY_PERSONA_IDS);

export const CALLER_REACTIONS = ['helpful', 'neutral', 'unhelpful', 'too_much'] as const;
export type CallerReaction = (typeof CALLER_REACTIONS)[number];
const REACTION_SET: ReadonlySet<string> = new Set(CALLER_REACTIONS);

export interface PredictionTimeWindow {
  readonly startAt: string;
  readonly endAt: string;
}

export interface RecommendedIntervention {
  readonly channel: InterventionChannel;
  readonly ownerPersonaId: OntologyPersonaId;
  readonly framingHint: string;
  readonly optimalWindow: PredictionTimeWindow;
  readonly urgency: number;
  readonly expectedValue: number;
  readonly requiresFocusClear: boolean;
}

export interface PredictionOutcome {
  readonly resolvedAt: string;
  readonly outcome: TerminalPredictionStatus;
  readonly realizedScore: number | null;
  readonly brierError: number | null;
  readonly evidenceClaimIds: readonly ClaimId[];
  readonly evidenceSessionId: string | null;
  readonly callerReaction?: CallerReaction;
}

export interface OntologyPrediction {
  readonly v: typeof ONTOLOGY_SCHEMA_VERSION;
  readonly id: PredictionId;
  readonly userId: string;
  readonly kind: PredictionKind;
  readonly horizon: PredictionHorizon;
  readonly summary: string;
  readonly rationale: string;
  readonly targetEntityIds: readonly EntityId[];
  readonly targetHyperedgeIds: readonly HyperedgeId[];
  readonly evidenceClaimIds: readonly ClaimId[];
  readonly causalEdgeIds: readonly EdgeId[];
  readonly dreamRunId: string | null;
  readonly confidence: number;
  readonly belief: BeliefPosterior;
  readonly targetWindow: PredictionTimeWindow;
  readonly intervention: RecommendedIntervention;
  readonly status: PredictionStatus;
  readonly outcome: PredictionOutcome | null;
  readonly domain: OntologyDomain;
  readonly sensitivity: SensitivityTier;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly forgottenAt: string | null;
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const onlyKeys = (o: Obj, ks: ReadonlySet<string>): boolean =>
  Object.keys(o).every((k) => ks.has(k));
const bounded = (v: unknown, max: number): v is string =>
  typeof v === 'string' && v.trim().length > 0 && v.length <= max;
const inRange = (v: unknown, min: number, max: number): v is number =>
  typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max;
const isNullableIso = (v: unknown): v is string | null => v === null || isIsoTimestamp(v);

const WINDOW_KEYS = new Set(['startAt', 'endAt']);
const INTERVENTION_KEYS = new Set(
  'channel ownerPersonaId framingHint optimalWindow urgency expectedValue requiresFocusClear'.split(
    ' '
  )
);
const OUTCOME_KEYS = new Set(
  'resolvedAt outcome realizedScore brierError evidenceClaimIds evidenceSessionId callerReaction'.split(
    ' '
  )
);
const DOC_KEYS = new Set(
  'v userId kind horizon summary rationale targetEntityIds targetHyperedgeIds evidenceClaimIds causalEdgeIds dreamRunId confidence belief targetWindow intervention status outcome domain sensitivity createdAt updatedAt forgottenAt'.split(
    ' '
  )
);

function parseList<T>(raw: unknown, fn: (item: unknown) => T | null): T[] | null {
  if (!Array.isArray(raw)) return null;
  const out: T[] = [];
  for (const item of raw) {
    const parsed = fn(item);
    if (parsed === null) return null;
    out.push(parsed);
  }
  return out;
}

/** Squared calibration error `(p - y)^2` for rolling Brier calibration. */
export function computeBrierError(confidence: number, realizedScore: number): number {
  const diff = confidence - realizedScore;
  return Math.round(diff * diff * 1_000_000) / 1_000_000;
}

export function parsePredictionTimeWindow(raw: unknown): PredictionTimeWindow | null {
  if (!isObj(raw) || !onlyKeys(raw, WINDOW_KEYS)) return null;
  if (!isIsoTimestamp(raw.startAt) || !isIsoTimestamp(raw.endAt)) return null;
  return Date.parse(raw.endAt) >= Date.parse(raw.startAt)
    ? { startAt: raw.startAt, endAt: raw.endAt }
    : null;
}

export function parseRecommendedIntervention(raw: unknown): RecommendedIntervention | null {
  if (!isObj(raw) || !onlyKeys(raw, INTERVENTION_KEYS)) return null;
  if (typeof raw.channel !== 'string' || !CHANNEL_SET.has(raw.channel)) return null;
  if (typeof raw.ownerPersonaId !== 'string' || !PERSONA_SET.has(raw.ownerPersonaId)) return null;
  const optimalWindow = parsePredictionTimeWindow(raw.optimalWindow);
  if (!bounded(raw.framingHint, 200) || !optimalWindow) return null;
  if (!inRange(raw.urgency, 0, 1) || !inRange(raw.expectedValue, 0, 1)) return null;
  if (typeof raw.requiresFocusClear !== 'boolean') return null;
  return {
    channel: raw.channel as InterventionChannel,
    ownerPersonaId: raw.ownerPersonaId as OntologyPersonaId,
    framingHint: raw.framingHint,
    optimalWindow,
    urgency: raw.urgency,
    expectedValue: raw.expectedValue,
    requiresFocusClear: raw.requiresFocusClear,
  };
}

export function parsePredictionOutcome(raw: unknown): PredictionOutcome | null {
  if (!isObj(raw) || !onlyKeys(raw, OUTCOME_KEYS) || !isIsoTimestamp(raw.resolvedAt)) return null;
  if (typeof raw.outcome !== 'string' || !TERMINAL_STATUS_SET.has(raw.outcome)) return null;
  if (raw.realizedScore !== null && !inRange(raw.realizedScore, 0, 1)) return null;
  if (raw.brierError !== null && !inRange(raw.brierError, 0, 1)) return null;
  const evidenceClaimIds = parseList(raw.evidenceClaimIds, parseClaimId);
  if (!evidenceClaimIds) return null;
  if (raw.evidenceSessionId !== null && !bounded(raw.evidenceSessionId, 200)) return null;
  const rx = raw.callerReaction;
  if (rx !== undefined && (typeof rx !== 'string' || !REACTION_SET.has(rx))) return null;
  const base: PredictionOutcome = {
    resolvedAt: raw.resolvedAt,
    outcome: raw.outcome as TerminalPredictionStatus,
    realizedScore: raw.realizedScore,
    brierError: raw.brierError,
    evidenceClaimIds,
    evidenceSessionId: raw.evidenceSessionId,
  };
  return rx !== undefined ? { ...base, callerReaction: rx as CallerReaction } : base;
}

/** Strict runtime parser for stored `OntologyPrediction` documents. Returns `null` on invalid data. */
export function toOntologyPrediction(id: string, data: unknown): OntologyPrediction | null {
  const predictionId = parsePredictionId(id);
  if (!predictionId || !isObj(data) || !onlyKeys(data, DOC_KEYS)) return null;
  if (data.v !== ONTOLOGY_SCHEMA_VERSION || !bounded(data.userId, 200)) return null;
  if (!isPredictionKind(data.kind)) return null;
  if (typeof data.horizon !== 'string' || !HORIZON_SET.has(data.horizon)) return null;
  if (!bounded(data.summary, 220) || !bounded(data.rationale, 400)) return null;
  const targetEntityIds = parseList(data.targetEntityIds, parseEntityId);
  const targetHyperedgeIds = parseList(data.targetHyperedgeIds, parseHyperedgeId);
  const evidenceClaimIds = parseList(data.evidenceClaimIds, parseClaimId);
  const causalEdgeIds = parseList(data.causalEdgeIds, parseEdgeId);
  if (!targetEntityIds || !targetHyperedgeIds || !evidenceClaimIds || !causalEdgeIds) return null;
  if (data.dreamRunId !== null && !isValidOntologyId(data.dreamRunId)) return null;
  const belief = parseBeliefPosterior(data.belief);
  const targetWindow = parsePredictionTimeWindow(data.targetWindow);
  const intervention = parseRecommendedIntervention(data.intervention);
  if (!inRange(data.confidence, 0, 1) || !belief || !targetWindow || !intervention) return null;
  if (typeof data.status !== 'string' || !STATUS_SET.has(data.status)) return null;
  const status = data.status as PredictionStatus;
  const outcome = data.outcome === null ? null : parsePredictionOutcome(data.outcome);
  if (data.outcome !== null && !outcome) return null;
  if (isTerminalPredictionStatus(status) ? outcome?.outcome !== status : outcome !== null) {
    return null;
  }
  if (!isOntologyDomain(data.domain) || !isSensitivityTier(data.sensitivity)) return null;
  if (!isIsoTimestamp(data.createdAt) || !isIsoTimestamp(data.updatedAt)) return null;
  if (!isNullableIso(data.forgottenAt)) return null;
  return {
    v: ONTOLOGY_SCHEMA_VERSION,
    id: predictionId,
    userId: data.userId,
    kind: data.kind,
    horizon: data.horizon as PredictionHorizon,
    summary: data.summary,
    rationale: data.rationale,
    targetEntityIds,
    targetHyperedgeIds,
    evidenceClaimIds,
    causalEdgeIds,
    dreamRunId: data.dreamRunId,
    confidence: data.confidence,
    belief,
    targetWindow,
    intervention,
    status,
    outcome,
    domain: data.domain,
    sensitivity: data.sensitivity,
    createdAt: data.createdAt,
    updatedAt: data.updatedAt,
    forgottenAt: data.forgottenAt,
  };
}
