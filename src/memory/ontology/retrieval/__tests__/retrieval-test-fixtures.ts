/**
 * Shared fictional fixtures for PR 4.1 ego-graph retrieval tests.
 * Fictional people/data only (Sam Rivera, Mia, Biscuit, 555-0142, example.com).
 */

import {
  asClaimId,
  asConceptId,
  asEdgeId,
  asEntityId,
  asHyperedgeId,
  asPredictionId,
  createDefaultSalienceState,
  ONTOLOGY_SCHEMA_VERSION,
  type BinaryPredicate,
  type CoreEntityType,
  type GraphView,
  type HyperedgeCueTrigger,
  type HyperedgeLifecycle,
  type OntologyDomain,
  type OntologyEdge,
  type OntologyEntity,
  type OntologyHyperedge,
  type OntologyPrediction,
  type PredictionKind,
  type PredictionStatus,
  type RoleBinding,
  type SensitivityTier,
} from '../../index.js';

export const TEST_UID = 'u-sam-rivera';
export const T0_ISO = '2026-11-01T10:00:00.000Z';
export const T1_ISO = '2026-12-01T10:00:00.000Z';
export const T2_ISO = '2026-12-09T10:00:00.000Z';
export const T3_ISO = '2026-12-16T10:00:00.000Z';

export const BASE_BELIEF = {
  mean: 0.85,
  variance: 0.03,
  observationCount: 3,
  calibrationBucket: 'direct_confirmed' as const,
};

export const BASE_PROVENANCE = {
  speaker: 'caller' as const,
  personaId: 'ferni',
  sourceKind: 'voice_turn' as const,
  sessionId: 'sess_sam_100',
  turnId: 'turn_1',
  utteredAt: T1_ISO,
  charSpan: [0, 32] as const,
  quoteHash: 'sha256_sam_rivera_quote',
  quotePreview: 'SENTINEL_QUOTE_SAM_RIVERA_555_0142',
  externalUri: null,
  kind: 'evidence' as const,
};

export function makeEntity(
  id: string,
  canonicalName: string,
  opts: {
    type?: CoreEntityType;
    domains?: readonly OntologyDomain[];
    sensitivity?: SensitivityTier;
    importance?: number;
    aliases?: readonly string[];
    forgottenAt?: string | null;
    mergedIntoId?: string | null;
  } = {}
): OntologyEntity {
  const aliases = opts.aliases ?? [];
  const tokens = [
    ...canonicalName.toLowerCase().split(/\s+/),
    ...aliases.flatMap((a) => a.toLowerCase().split(/\s+/)),
  ].filter((t) => t.length > 0);
  return {
    v: ONTOLOGY_SCHEMA_VERSION,
    id: asEntityId(id),
    userId: TEST_UID,
    type: opts.type ?? 'person',
    canonicalKey: `${opts.type ?? 'person'}:${id}`,
    canonicalName,
    aliases,
    searchTokens: [...new Set(tokens)],
    conceptIds: [],
    openLabels: [],
    domains: opts.domains ?? ['general'],
    sensitivity: opts.sensitivity ?? 'ordinary',
    externalUris: [],
    embedding: null,
    salience: {
      ...createDefaultSalienceState(T1_ISO),
      baseImportance: opts.importance ?? 0.6,
    },
    mergedIntoId: opts.mergedIntoId ? asEntityId(opts.mergedIntoId) : null,
    mergedFromIds: [],
    sourceRefs: [],
    createdAt: T0_ISO,
    updatedAt: T1_ISO,
    forgottenAt: opts.forgottenAt ?? null,
  };
}

export function makeEdge(
  id: string,
  sourceId: string,
  targetId: string,
  predicate: BinaryPredicate,
  opts: {
    views?: readonly GraphView[];
    strength?: number;
    beliefMean?: number;
    domain?: OntologyDomain;
    sensitivity?: SensitivityTier;
    validFrom?: string | null;
    validTo?: string | null;
    supersededAt?: string | null;
    forgottenAt?: string | null;
    claimIds?: readonly string[];
  } = {}
): OntologyEdge {
  return {
    v: ONTOLOGY_SCHEMA_VERSION,
    id: asEdgeId(id),
    userId: TEST_UID,
    sourceId: asEntityId(sourceId),
    targetId: asEntityId(targetId),
    predicate,
    qualifier: null,
    views: opts.views ?? ['entity'],
    temporal: {
      validFrom: opts.validFrom !== undefined ? opts.validFrom : T0_ISO,
      validTo: opts.validTo !== undefined ? opts.validTo : null,
      eventDate: '2026-12-01',
      recordedAt: T1_ISO,
      supersededAt: opts.supersededAt !== undefined ? opts.supersededAt : null,
      lastConfirmedAt: T1_ISO,
      callerTimeZone: 'America/New_York',
      temporalCertainty: 'exact',
    },
    strength: opts.strength ?? 0.85,
    belief: { ...BASE_BELIEF, mean: opts.beliefMean ?? 0.85 },
    valence: 0.2,
    domain: opts.domain ?? 'general',
    sensitivity: opts.sensitivity ?? 'ordinary',
    supportingClaimIds: (opts.claimIds ?? [`clm_${id}`]).map(asClaimId),
    provenance: BASE_PROVENANCE,
    forgottenAt: opts.forgottenAt ?? null,
  };
}

export function makeHyperedge(
  id: string,
  trigger: string,
  summary: string,
  roles: readonly RoleBinding[],
  opts: {
    lifecycle?: HyperedgeLifecycle;
    cueTrigger?: HyperedgeCueTrigger;
    domain?: OntologyDomain;
    sensitivity?: SensitivityTier;
    validFrom?: string | null;
    validTo?: string | null;
    supersededAt?: string | null;
    forgottenAt?: string | null;
    beliefMean?: number;
    causalPrevIds?: readonly string[];
    causalNextIds?: readonly string[];
    claimIds?: readonly string[];
  } = {}
): OntologyHyperedge {
  return {
    v: ONTOLOGY_SCHEMA_VERSION,
    id: asHyperedgeId(id),
    userId: TEST_UID,
    eventConceptId: asConceptId('cnc_core:event'),
    trigger,
    summary,
    roles,
    temporal: {
      validFrom: opts.validFrom !== undefined ? opts.validFrom : T0_ISO,
      validTo: opts.validTo !== undefined ? opts.validTo : null,
      eventDate: '2026-12-10',
      recordedAt: T1_ISO,
      supersededAt: opts.supersededAt !== undefined ? opts.supersededAt : null,
      lastConfirmedAt: T1_ISO,
      callerTimeZone: 'America/New_York',
      temporalCertainty: 'exact',
    },
    lifecycle: opts.lifecycle ?? 'upcoming',
    affect: { primaryEmotion: 'care', valence: 0.3, intensity: 0.6 },
    ...(opts.cueTrigger ? { cueTrigger: opts.cueTrigger } : {}),
    parentHyperedgeId: null,
    causalPrevIds: (opts.causalPrevIds ?? []).map(asHyperedgeId),
    causalNextIds: (opts.causalNextIds ?? []).map(asHyperedgeId),
    evidenceClaimIds: (opts.claimIds ?? [`clm_${id}`]).map(asClaimId),
    domain: opts.domain ?? 'dates',
    topicIds: [],
    sensitivity: opts.sensitivity ?? 'ordinary',
    belief: { ...BASE_BELIEF, mean: opts.beliefMean ?? 0.85 },
    provenance: BASE_PROVENANCE,
    embedding: null,
    forgottenAt: opts.forgottenAt ?? null,
  };
}

export function makePrediction(
  id: string,
  summary: string,
  targetEntityIds: readonly string[],
  opts: {
    kind?: PredictionKind;
    status?: PredictionStatus;
    confidence?: number;
    urgency?: number;
    domain?: OntologyDomain;
    sensitivity?: SensitivityTier;
    startAt?: string;
    endAt?: string;
    forgottenAt?: string | null;
    claimIds?: readonly string[];
  } = {}
): OntologyPrediction {
  return {
    v: ONTOLOGY_SCHEMA_VERSION,
    id: asPredictionId(id),
    userId: TEST_UID,
    kind: opts.kind ?? 'Anticipation',
    horizon: 'near_term',
    summary,
    rationale: 'SENTINEL_RATIONALE_EXAMPLE_COM',
    targetEntityIds: targetEntityIds.map(asEntityId),
    targetHyperedgeIds: [],
    evidenceClaimIds: (opts.claimIds ?? [`clm_${id}`]).map(asClaimId),
    causalEdgeIds: [],
    dreamRunId: null,
    confidence: opts.confidence ?? 0.82,
    belief: { ...BASE_BELIEF, mean: opts.confidence ?? 0.82 },
    targetWindow: { startAt: opts.startAt ?? T1_ISO, endAt: opts.endAt ?? T3_ISO },
    intervention: {
      channel: 'in_call_opener',
      ownerPersonaId: 'ferni',
      framingHint: 'SENTINEL_FRAMING_HINT_SAM',
      optimalWindow: { startAt: opts.startAt ?? T1_ISO, endAt: opts.endAt ?? T3_ISO },
      urgency: opts.urgency ?? 0.8,
      expectedValue: 0.85,
      requiresFocusClear: false,
    },
    status: opts.status ?? 'active',
    outcome: null,
    domain: opts.domain ?? 'health',
    sensitivity: opts.sensitivity ?? 'ordinary',
    createdAt: T1_ISO,
    updatedAt: T1_ISO,
    forgottenAt: opts.forgottenAt ?? null,
  };
}
