/**
 * Integration tests for ONTOLOGY_CORE=off zero-read/zero-write no-op & safety gates
 * across all PR 2.2 graph, topic, prediction, and forget-cascade use cases.
 *
 * Fictional fixtures only (Sam Rivera, Mia, Biscuit, 555-0142, example.com).
 */

import { describe, expect, it, vi } from 'vitest';
import { fakeFirestore } from '../../../services/stores/__tests__/fake-firestore.js';
import {
  asClaimId,
  asConceptId,
  asEntityId,
  asPredictionId,
  cascadeForgetEvidenceClaim,
  firestoreOntologyGraphStore,
  firestoreOntologyPredictionStore,
  queryEdges,
  queryHyperedges,
  queryPredictions,
  queryTopics,
  resolvePredictionOutcome,
  upsertEdge,
  upsertHyperedge,
  upsertPrediction,
  upsertTopic,
  type OntologyGraphStore,
  type OntologyPredictionStore,
} from '../index.js';

const ON = { ONTOLOGY_CORE: 'on' };
const OFF = { ONTOLOGY_CORE: 'off' };
const UID = 'u-sam-rivera';
const T1 = new Date('2026-12-09T10:00:00.000Z');
const T2 = new Date('2026-12-10T10:00:00.000Z');
const T3 = new Date('2026-12-16T10:00:00.000Z');

const BELIEF = {
  mean: 0.82,
  variance: 0.04,
  observationCount: 2,
  calibrationBucket: 'direct_confirmed' as const,
};
const TEMPORAL = {
  validFrom: T1.toISOString(),
  validTo: null,
  eventDate: '2026-12-09',
  recordedAt: T1.toISOString(),
  supersededAt: null,
  lastConfirmedAt: T1.toISOString(),
  callerTimeZone: 'America/New_York',
  temporalCertainty: 'exact' as const,
};
const PROVENANCE = {
  speaker: 'caller' as const,
  personaId: 'ferni',
  sourceKind: 'voice_turn' as const,
  sessionId: 'sess_sam_001',
  turnId: 'turn_1',
  utteredAt: T1.toISOString(),
  charSpan: [0, 24] as const,
  quoteHash: 'sha256_sam_rivera_001',
  quotePreview: 'Sam Rivera walked Biscuit',
  externalUri: null,
  kind: 'evidence' as const,
};
const INTERVENTION = {
  channel: 'in_call_opener' as const,
  ownerPersonaId: 'ferni' as const,
  framingHint: 'Check in gently on Biscuit',
  optimalWindow: { startAt: T1.toISOString(), endAt: T3.toISOString() },
  urgency: 0.7,
  expectedValue: 0.85,
  requiresFocusClear: false,
};

describe('ONTOLOGY_CORE=off zero-read/zero-write no-op & safety gates', () => {
  it('performs zero store reads or writes across all graph & prediction operations when off', async () => {
    const graphSpy: OntologyGraphStore = {
      getEdgeById: vi.fn(),
      listEdges: vi.fn(),
      listEdgesBySupportingClaim: vi.fn(),
      getHyperedgeById: vi.fn(),
      listHyperedges: vi.fn(),
      listHyperedgesByEvidenceClaim: vi.fn(),
      getTopicById: vi.fn(),
      getTopicBySlug: vi.fn(),
      listTopics: vi.fn(),
      runTransaction: vi.fn(),
    };
    const predSpy: OntologyPredictionStore = {
      getById: vi.fn(),
      listByUser: vi.fn(),
      listByEvidenceClaim: vi.fn(),
      runTransaction: vi.fn(),
    };

    expect(
      await upsertEdge(
        graphSpy,
        UID,
        {
          sourceId: asEntityId('ent_sam'),
          targetId: asEntityId('ent_mia'),
          predicate: 'friend_of',
          temporal: TEMPORAL,
          strength: 0.8,
          belief: BELIEF,
          valence: 0.6,
          domain: 'people',
          supportingClaimIds: [asClaimId('clm_1')],
          provenance: PROVENANCE,
        },
        OFF
      )
    ).toEqual({ ok: false, reason: 'disabled' });
    expect(await queryEdges(graphSpy, UID, { view: 'causal' }, OFF)).toEqual([]);
    expect(
      await upsertHyperedge(
        graphSpy,
        UID,
        {
          eventConceptId: asConceptId('cnc_walk'),
          trigger: 'park_walk',
          summary: 'Walked Biscuit',
          roles: [{ role: 'agent', entityId: asEntityId('ent_sam') }],
          temporal: TEMPORAL,
          lifecycle: 'happened',
          affect: { primaryEmotion: 'joy', valence: 0.6, intensity: 0.5 },
          evidenceClaimIds: [asClaimId('clm_1')],
          domain: 'people',
          belief: BELIEF,
          provenance: PROVENANCE,
        },
        OFF
      )
    ).toEqual({ ok: false, reason: 'disabled' });
    expect(await queryHyperedges(graphSpy, UID, {}, OFF)).toEqual([]);
    expect(
      await upsertTopic(
        graphSpy,
        UID,
        { slug: 'marathon', label: 'Marathon', domain: 'health' },
        OFF
      )
    ).toEqual({ ok: false, reason: 'disabled' });
    expect(await queryTopics(graphSpy, UID, {}, OFF)).toEqual([]);
    expect(
      await upsertPrediction(
        predSpy,
        UID,
        {
          kind: 'Risk',
          horizon: 'near_term',
          summary: 'Sleep dip before trip',
          rationale: 'Late flights usually disrupt routine',
          targetEntityIds: [asEntityId('ent_sam')],
          evidenceClaimIds: [asClaimId('clm_1')],
          confidence: 0.7,
          belief: BELIEF,
          targetWindow: { startAt: T1.toISOString(), endAt: T3.toISOString() },
          intervention: INTERVENTION,
          domain: 'health',
        },
        OFF
      )
    ).toEqual({ ok: false, reason: 'disabled' });
    expect(
      await resolvePredictionOutcome(
        predSpy,
        UID,
        asPredictionId('prd_1'),
        {
          resolvedAt: T2.toISOString(),
          outcome: 'confirmed',
          realizedScore: 1,
          brierError: null,
          evidenceClaimIds: [],
          evidenceSessionId: null,
        },
        { env: OFF }
      )
    ).toEqual({ ok: false, reason: 'disabled' });
    expect(await queryPredictions(predSpy, UID, {}, OFF)).toEqual([]);
    expect(
      await cascadeForgetEvidenceClaim(
        { graphStore: graphSpy, predictionStore: predSpy },
        UID,
        asClaimId('clm_1'),
        { env: OFF }
      )
    ).toEqual({ ok: false, reason: 'disabled' });

    for (const fn of [...Object.values(graphSpy), ...Object.values(predSpy)]) {
      expect(fn).not.toHaveBeenCalled();
    }
  });

  it('refuses non-member IDs and erased accounts', async () => {
    const fake = fakeFirestore();
    fake.docs.set(`bogle_users/${UID}`, { displayName: 'Sam Rivera', erasing: true });
    const graphStore = firestoreOntologyGraphStore(fake.db);
    const predictionStore = firestoreOntologyPredictionStore(fake.db);

    expect(
      await upsertTopic(
        graphStore,
        'anon:guest',
        { slug: 'sleep', label: 'Sleep', domain: 'health' },
        ON
      )
    ).toEqual({ ok: false, reason: 'not_member' });
    expect(
      await upsertTopic(graphStore, UID, { slug: 'sleep', label: 'Sleep', domain: 'health' }, ON)
    ).toEqual({ ok: false, reason: 'erased' });
    expect(
      await cascadeForgetEvidenceClaim({ graphStore, predictionStore }, UID, asClaimId('clm_1'), {
        env: ON,
      })
    ).toEqual({ ok: false, reason: 'erased' });
  });
});
