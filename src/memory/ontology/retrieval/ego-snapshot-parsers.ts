/**
 * Item parsers for `ontology_snapshots/ego_v2` entities, edges, hyperedges, and predictions.
 * Validates all enum fields against canonical domain sets (zero unsafe casts).
 *
 * Pure domain/retrieval module: zero Firestore or vendor SDK imports.
 *
 * @module memory/ontology/retrieval/ego-snapshot-parsers
 */

import { isCoreEntityType } from '../domain/entity.js';
import {
  INTERVENTION_CHANNELS,
  ONTOLOGY_PERSONA_IDS,
  PREDICTION_HORIZONS,
  PREDICTION_STATUSES,
  isPredictionKind,
  parsePredictionTimeWindow,
  type InterventionChannel,
  type OntologyPersonaId,
  type PredictionHorizon,
  type PredictionStatus,
} from '../domain/prediction.js';
import {
  isCalendarDay,
  isIsoTimestamp,
  isOntologyDomain,
  isSensitivityTier,
  parseClaimId,
  parseConceptId,
  parseEdgeId,
  parseEntityId,
  parseHyperedgeId,
  parsePredictionId,
  parseSalienceState,
} from '../domain/primitives.js';
import {
  isBinaryPredicate,
  isGraphView,
  isHyperedgeLifecycle,
  parseHyperedgeAffect,
  parseHyperedgeCueTrigger,
  parseRoleBinding,
} from '../domain/relationship.js';
import type {
  EgoSnapshotEdge,
  EgoSnapshotEntity,
  EgoSnapshotHyperedge,
  EgoSnapshotPrediction,
  EgoTemporalBounds,
} from './ego-snapshot-types.js';

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const onlyKeys = (o: Obj, ks: ReadonlySet<string>): boolean =>
  Object.keys(o).every((k) => ks.has(k));
const bounded = (v: unknown, max: number): v is string =>
  typeof v === 'string' && v.trim().length > 0 && v.length <= max;
const inRange = (v: unknown, min: number, max: number): v is number =>
  typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max;
const isNullableIso = (v: unknown): v is string | null => v === null || isIsoTimestamp(v);

const HORIZON_SET: ReadonlySet<string> = new Set(PREDICTION_HORIZONS);
const PERSONA_SET: ReadonlySet<string> = new Set(ONTOLOGY_PERSONA_IDS);
const CHANNEL_SET: ReadonlySet<string> = new Set(INTERVENTION_CHANNELS);
const STATUS_SET: ReadonlySet<string> = new Set(PREDICTION_STATUSES);
const isHorizon = (v: unknown): v is PredictionHorizon =>
  typeof v === 'string' && HORIZON_SET.has(v);
const isPersona = (v: unknown): v is OntologyPersonaId =>
  typeof v === 'string' && PERSONA_SET.has(v);
const isChannel = (v: unknown): v is InterventionChannel =>
  typeof v === 'string' && CHANNEL_SET.has(v);
const isStatus = (v: unknown): v is PredictionStatus => typeof v === 'string' && STATUS_SET.has(v);

const TEMPORAL_KEYS = new Set(['validFrom', 'validTo', 'eventDate', 'recordedAt', 'supersededAt']);

export function parseSnapshotList<T>(
  raw: unknown,
  fn: (item: unknown) => T | null,
  maxLen: number
): T[] | null {
  if (!Array.isArray(raw) || raw.length > maxLen) return null;
  const out: T[] = [];
  for (const item of raw) {
    const parsed = fn(item);
    if (parsed === null) return null;
    out.push(parsed);
  }
  return out;
}

function parseStrings(raw: unknown, maxItems: number, maxLen: number): string[] | null {
  if (!Array.isArray(raw) || raw.length > maxItems) return null;
  return raw.every((s) => bounded(s, maxLen)) ? (raw as string[]) : null;
}

function parseTemporal(raw: unknown): EgoTemporalBounds | null {
  if (!isObj(raw) || !onlyKeys(raw, TEMPORAL_KEYS)) return null;
  if (!isNullableIso(raw.validFrom) || !isNullableIso(raw.validTo)) return null;
  if (!isNullableIso(raw.supersededAt) || !isIsoTimestamp(raw.recordedAt)) return null;
  if (raw.eventDate !== null && !isCalendarDay(raw.eventDate)) return null;
  return {
    validFrom: raw.validFrom,
    validTo: raw.validTo,
    eventDate: raw.eventDate,
    recordedAt: raw.recordedAt,
    supersededAt: raw.supersededAt,
  };
}

export function parseSnapshotEntity(raw: unknown): EgoSnapshotEntity | null {
  if (!isObj(raw)) return null;
  const id = parseEntityId(raw.id);
  const aliases = parseStrings(raw.aliases, 16, 120);
  const searchTokens = parseStrings(raw.searchTokens, 24, 120);
  const salience = parseSalienceState(raw.salience);
  if (!id || !isCoreEntityType(raw.type) || !bounded(raw.canonicalName, 120)) return null;
  if (!aliases || !searchTokens || !salience || !isSensitivityTier(raw.sensitivity)) return null;
  if (
    !Array.isArray(raw.domains) ||
    raw.domains.length === 0 ||
    !raw.domains.every(isOntologyDomain)
  ) {
    return null;
  }
  return {
    id,
    type: raw.type,
    canonicalName: raw.canonicalName,
    aliases,
    searchTokens,
    domains: raw.domains,
    sensitivity: raw.sensitivity,
    salience,
  };
}

export function parseSnapshotEdge(raw: unknown): EgoSnapshotEdge | null {
  if (!isObj(raw)) return null;
  const id = parseEdgeId(raw.id);
  const sourceId = parseEntityId(raw.sourceId);
  const targetId = parseEntityId(raw.targetId);
  const temporal = parseTemporal(raw.temporal);
  const claims = parseSnapshotList(raw.supportingClaimIds, parseClaimId, 16);
  if (!id || !sourceId || !targetId || !isBinaryPredicate(raw.predicate) || !temporal || !claims) {
    return null;
  }
  if (raw.qualifier !== null && !bounded(raw.qualifier, 160)) return null;
  if (!Array.isArray(raw.views) || raw.views.length === 0 || !raw.views.every(isGraphView)) {
    return null;
  }
  if (!inRange(raw.strength, 0, 1) || !inRange(raw.beliefMean, 0, 1)) return null;
  if (!inRange(raw.beliefVariance, 0, 0.25) || !inRange(raw.valence, -1, 1)) return null;
  if (!isOntologyDomain(raw.domain) || !isSensitivityTier(raw.sensitivity)) return null;
  return {
    id,
    sourceId,
    targetId,
    predicate: raw.predicate,
    qualifier: raw.qualifier,
    views: raw.views,
    temporal,
    strength: raw.strength,
    beliefMean: raw.beliefMean,
    beliefVariance: raw.beliefVariance,
    valence: raw.valence,
    domain: raw.domain,
    sensitivity: raw.sensitivity,
    supportingClaimIds: claims,
  };
}

export function parseSnapshotHyperedge(raw: unknown): EgoSnapshotHyperedge | null {
  if (!isObj(raw)) return null;
  const id = parseHyperedgeId(raw.id);
  const eventConceptId = parseConceptId(raw.eventConceptId);
  const roles = parseSnapshotList(raw.roles, parseRoleBinding, 16);
  const temporal = parseTemporal(raw.temporal);
  const affect = parseHyperedgeAffect(raw.affect);
  const prev = parseSnapshotList(raw.causalPrevIds, parseHyperedgeId, 16);
  const next = parseSnapshotList(raw.causalNextIds, parseHyperedgeId, 16);
  const claims = parseSnapshotList(raw.evidenceClaimIds, parseClaimId, 16);
  if (!id || !eventConceptId || !roles || roles.length === 0 || !temporal || !affect) return null;
  if (!prev || !next || !claims || !bounded(raw.trigger, 160) || !bounded(raw.summary, 200)) {
    return null;
  }
  if (!isHyperedgeLifecycle(raw.lifecycle) || !isOntologyDomain(raw.domain)) return null;
  if (!isSensitivityTier(raw.sensitivity) || !inRange(raw.beliefMean, 0, 1)) return null;
  if (!inRange(raw.beliefVariance, 0, 0.25)) return null;
  const cue = raw.cueTrigger === undefined ? undefined : parseHyperedgeCueTrigger(raw.cueTrigger);
  if (raw.cueTrigger !== undefined && !cue) return null;
  const base: EgoSnapshotHyperedge = {
    id,
    eventConceptId,
    trigger: raw.trigger,
    summary: raw.summary,
    roles,
    temporal,
    lifecycle: raw.lifecycle,
    affect,
    causalPrevIds: prev,
    causalNextIds: next,
    evidenceClaimIds: claims,
    domain: raw.domain,
    sensitivity: raw.sensitivity,
    beliefMean: raw.beliefMean,
    beliefVariance: raw.beliefVariance,
  };
  return cue !== undefined && cue !== null ? { ...base, cueTrigger: cue } : base;
}

export function parseSnapshotPrediction(raw: unknown): EgoSnapshotPrediction | null {
  if (!isObj(raw)) return null;
  const id = parsePredictionId(raw.id);
  const ents = parseSnapshotList(raw.targetEntityIds, parseEntityId, 16);
  const hyps = parseSnapshotList(raw.targetHyperedgeIds, parseHyperedgeId, 16);
  const claims = parseSnapshotList(raw.evidenceClaimIds, parseClaimId, 16);
  const edges = parseSnapshotList(raw.causalEdgeIds, parseEdgeId, 16);
  const win = parsePredictionTimeWindow(raw.targetWindow);
  if (!id || !isPredictionKind(raw.kind) || !bounded(raw.summary, 220) || !win) return null;
  if (!ents || !hyps || !claims || !edges || !inRange(raw.confidence, 0, 1)) return null;
  if (!inRange(raw.beliefMean, 0, 1) || !inRange(raw.beliefVariance, 0, 0.25)) return null;
  if (!inRange(raw.urgency, 0, 1) || !inRange(raw.expectedValue, 0, 1)) return null;
  if (!isOntologyDomain(raw.domain) || !isSensitivityTier(raw.sensitivity)) return null;
  if (!isHorizon(raw.horizon) || !isPersona(raw.ownerPersonaId)) return null;
  if (!isChannel(raw.channel) || !isStatus(raw.status)) return null;
  return {
    id,
    kind: raw.kind,
    horizon: raw.horizon,
    summary: raw.summary,
    targetEntityIds: ents,
    targetHyperedgeIds: hyps,
    evidenceClaimIds: claims,
    causalEdgeIds: edges,
    confidence: raw.confidence,
    beliefMean: raw.beliefMean,
    beliefVariance: raw.beliefVariance,
    targetWindow: win,
    urgency: raw.urgency,
    expectedValue: raw.expectedValue,
    ownerPersonaId: raw.ownerPersonaId,
    channel: raw.channel,
    status: raw.status,
    domain: raw.domain,
    sensitivity: raw.sensitivity,
  };
}
