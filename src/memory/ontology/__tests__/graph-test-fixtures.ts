/**
 * Shared fictional fixtures & builders for PR 2.2 ontology graph & prediction tests.
 * Fictional entities only: Sam Rivera, Mia, Biscuit, 555-0142, example.com.
 */

import { asConceptId, asEntityId, type ClaimId, type EdgeId } from '../index.js';

export const TEST_UID = 'u-sam-rivera';
export const T0_ISO = '2026-12-01T10:00:00.000Z';
export const T1_ISO = '2026-12-09T10:00:00.000Z';
export const T2_ISO = '2026-12-10T10:00:00.000Z';
export const T3_ISO = '2026-12-16T10:00:00.000Z';

export const TEST_BELIEF = {
  mean: 0.82,
  variance: 0.04,
  observationCount: 2,
  calibrationBucket: 'direct_confirmed' as const,
};

export const TEST_TEMPORAL = {
  validFrom: T1_ISO,
  validTo: null,
  eventDate: '2026-12-09',
  recordedAt: T1_ISO,
  supersededAt: null,
  lastConfirmedAt: T1_ISO,
  callerTimeZone: 'America/New_York',
  temporalCertainty: 'exact' as const,
};

export const TEST_PROVENANCE = {
  speaker: 'caller' as const,
  personaId: 'ferni',
  sourceKind: 'voice_turn' as const,
  sessionId: 'sess_sam_001',
  turnId: 'turn_2',
  utteredAt: T1_ISO,
  charSpan: [0, 34] as const,
  quoteHash: 'sha256_sam_rivera_002',
  quotePreview: 'SENTINEL_QUOTE_SAM_RIVERA_555_0142',
  externalUri: null,
  kind: 'evidence' as const,
};

export const TEST_INTERVENTION = {
  channel: 'in_call_opener' as const,
  ownerPersonaId: 'ferni' as const,
  framingHint: 'SENTINEL_HINT_BISCUIT_EXAMPLE_COM',
  optimalWindow: { startAt: T1_ISO, endAt: T3_ISO },
  urgency: 0.7,
  expectedValue: 0.85,
  requiresFocusClear: false,
};

export function vetHyperedgeInput(claimId: ClaimId) {
  return {
    eventConceptId: asConceptId('cnc_vet_visit'),
    trigger: 'vet_checkup',
    summary: 'SENTINEL_SUMMARY_MIA_BISCUIT',
    roles: [
      { role: 'agent' as const, entityId: asEntityId('ent_sam') },
      { role: 'co_participant' as const, entityId: asEntityId('ent_mia') },
      { role: 'patient' as const, entityId: asEntityId('ent_biscuit') },
    ],
    temporal: TEST_TEMPORAL,
    lifecycle: 'planned' as const,
    affect: { primaryEmotion: 'anxious', valence: 0.1, intensity: 0.6 },
    cueTrigger: {
      kind: 'date_before' as const,
      fireAt: T3_ISO,
      leadDays: 2,
      firedAt: null,
      cancelledAt: null,
    },
    evidenceClaimIds: [claimId],
    domain: 'health' as const,
    belief: TEST_BELIEF,
    provenance: TEST_PROVENANCE,
  };
}

export function anticipationPredictionInput(
  claimId: ClaimId,
  causalEdgeIds: readonly EdgeId[],
  at: Date
) {
  return {
    kind: 'Anticipation' as const,
    horizon: 'near_term' as const,
    summary: 'SENTINEL_PRED_SUMMARY_SAM',
    rationale: 'SENTINEL_PRED_RATIONALE_555_0142',
    targetEntityIds: [asEntityId('ent_sam'), asEntityId('ent_biscuit')],
    evidenceClaimIds: [claimId],
    causalEdgeIds,
    confidence: 0.8,
    belief: TEST_BELIEF,
    targetWindow: { startAt: T1_ISO, endAt: T3_ISO },
    intervention: TEST_INTERVENTION,
    domain: 'health' as const,
    at,
  };
}
