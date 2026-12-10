/**
 * Shared fictional ontology fixtures for PR 5.2 reasoning tests.
 * Fictional entities only: Sam Rivera, Mia, Biscuit, 555-0142, example.com.
 */

import {
  asClaimId,
  asConceptId,
  asEdgeId,
  asEntityId,
  asHyperedgeId,
  type OntologyEdge,
  type OntologyHyperedge,
} from '../../../memory/ontology/index.js';
import type { CausalEdgeRecord, CuriosityGapCandidate } from '../index.js';

export const NOW_ISO = '2026-12-09T15:00:00.000Z';

export const TEST_CURIOSITY_CANDIDATES: readonly CuriosityGapCandidate[] = [
  {
    targetId: 'ent_biscuit_vet',
    kind: 'stale_or_uncertain_entity',
    topicSlug: 'pet_care',
    salience: 0.65,
    variance: 0.14,
    missingSlotRatio: 0.4,
    ambiguityOrDrift: 0.2,
    lastConfirmedAt: '2026-11-01T10:00:00.000Z',
    sensitivity: 'ordinary',
    forgottenAt: null,
    gentleQuestion: 'How did Biscuit do at the vet follow-up, if you feel like sharing?',
  },
  {
    targetId: 'ent_sleep',
    kind: 'open_causal_fork',
    topicSlug: 'sleep',
    salience: 0.92,
    variance: 0.24,
    missingSlotRatio: 0.85,
    ambiguityOrDrift: 0.9,
    lastConfirmedAt: '2026-11-10T10:00:00.000Z',
    sensitivity: 'ordinary',
    forgottenAt: null,
    gentleQuestion:
      'Do the rough nights feel more tied to late work or to something else on your mind?',
  },
  {
    targetId: 'goal_dinner',
    kind: 'unverified_bdi_drift',
    topicSlug: 'family_dinners',
    salience: 0.82,
    variance: 0.16,
    missingSlotRatio: 0.5,
    ambiguityOrDrift: 0.75,
    lastConfirmedAt: '2026-11-28T10:00:00.000Z',
    sensitivity: 'ordinary',
    forgottenAt: null,
    gentleQuestion: 'What has been getting in the way of dinners with Mia lately?',
  },
];

export const TEST_BELIEF = {
  mean: 0.9,
  variance: 0.04,
  observationCount: 4,
  calibrationBucket: 'direct_confirmed' as const,
};

export const TEST_TEMPORAL = {
  validFrom: '2026-11-01T00:00:00.000Z',
  validTo: null,
  eventDate: '2026-12-01',
  recordedAt: '2026-12-01T10:00:00.000Z',
  supersededAt: null,
  lastConfirmedAt: '2026-12-01T10:00:00.000Z',
  callerTimeZone: 'America/New_York',
  temporalCertainty: 'exact' as const,
};

export const TEST_PROVENANCE = {
  speaker: 'caller' as const,
  personaId: 'ferni',
  sourceKind: 'voice_turn' as const,
  sessionId: 'sess_sam_001',
  turnId: 'turn_1',
  utteredAt: '2026-12-01T10:00:00.000Z',
  charSpan: null,
  quoteHash: 'sha256_sam_reasoning',
  quotePreview: null,
  externalUri: null,
  kind: 'claim' as const,
};

export type EdgeExtra = Partial<OntologyEdge> & {
  causalPolarity?: 'positive' | 'negative' | 1 | -1;
  causalStrength?: number;
  lagDays?: number;
  retractedAt?: string | null;
  invalidatedAt?: string | null;
  epistemicState?: 'asserted' | 'retracted' | 'superseded' | 'quarantined';
};

export function makeTestEdge(
  id: string,
  sourceId: string,
  targetId: string,
  opts: EdgeExtra = {}
): OntologyEdge & CausalEdgeRecord {
  const {
    causalPolarity,
    causalStrength,
    lagDays,
    retractedAt,
    invalidatedAt,
    epistemicState,
    ...rest
  } = opts;
  const base: OntologyEdge = {
    v: 2,
    id: asEdgeId(id),
    userId: 'u-sam-rivera',
    sourceId: asEntityId(sourceId),
    targetId: asEntityId(targetId),
    predicate: 'causes',
    qualifier: null,
    views: ['causal'],
    temporal: TEST_TEMPORAL,
    strength: 0.85,
    valence: 0.4,
    belief: TEST_BELIEF,
    causalMeta: {
      mechanism: 'habit_chain',
      lagHours: 24,
      modifiableByCaller: true,
      evidenceCount: 3,
    },
    supportingClaimIds: [asClaimId(`clm_${id}`)],
    provenance: TEST_PROVENANCE,
    domain: 'health',
    sensitivity: 'ordinary',
    forgottenAt: null,
    ...rest,
  };
  return {
    ...base,
    ...(causalPolarity !== undefined ? { causalPolarity } : {}),
    ...(causalStrength !== undefined ? { causalStrength } : {}),
    ...(lagDays !== undefined ? { lagDays } : {}),
    ...(retractedAt !== undefined ? { retractedAt } : {}),
    ...(invalidatedAt !== undefined ? { invalidatedAt } : {}),
    ...(epistemicState !== undefined ? { epistemicState } : {}),
  };
}

export function makeTestHyperedge(
  id: string,
  causeId: string,
  outcomeId: string,
  overrides: Partial<OntologyHyperedge> = {}
): OntologyHyperedge {
  return {
    v: 2,
    id: asHyperedgeId(id),
    userId: 'u-sam-rivera',
    eventConceptId: asConceptId('cnc_sprint'),
    trigger: 'late_sprint',
    summary: 'Sam late-night sprint hurts morning walk with Biscuit',
    roles: [
      { role: 'cause', entityId: asEntityId(causeId) },
      { role: 'outcome', entityId: asEntityId(outcomeId) },
    ],
    temporal: TEST_TEMPORAL,
    lifecycle: 'happened',
    affect: { primaryEmotion: 'tired', valence: -0.7, intensity: 0.8 },
    parentHyperedgeId: null,
    causalPrevIds: [],
    causalNextIds: [],
    evidenceClaimIds: [asClaimId(`clm_${id}`)],
    domain: 'health',
    topicIds: [],
    belief: TEST_BELIEF,
    provenance: TEST_PROVENANCE,
    sensitivity: 'ordinary',
    embedding: null,
    forgottenAt: null,
    ...overrides,
  };
}
