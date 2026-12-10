import type { Firestore } from '@google-cloud/firestore';
import { describe, expect, it, vi } from 'vitest';

import { classifyFactDomain, resolveRecordDomain, stampRecordDomain } from '../fact-domain.js';
import { FACT_VERSION, toFact, type Fact } from '../../facts/fact.js';
import { proposeFact } from '../../writer/memory-writer.js';
import {
  ONTOLOGY_SCHEMA_VERSION,
  asConceptId,
  asEdgeId,
  asEntityId,
  asHyperedgeId,
  asPredictionId,
  type BeliefPosterior,
  type BiTemporalWindow,
  type ProvenanceSpan,
} from '../../ontology/domain/primitives.js';
import type { OntologyEdge } from '../../ontology/domain/relationship.js';
import type { OntologyHyperedge } from '../../ontology/domain/hyperedge.js';
import type { OntologyPrediction } from '../../ontology/domain/prediction.js';

vi.mock('../../adapters/firestore/forgotten-store.js', () => ({
  firestoreForgottenStore: () => ({
    readForgotten: async () => ({ topics: [] }),
  }),
}));

const NOW = '2026-12-09T13:00:00.000Z';

function makeLegacyV1Fact(overrides: Partial<Fact> = {}): Fact {
  return {
    v: FACT_VERSION,
    id: 'fact_sam_001',
    subjectId: 'self',
    attribute: 'other',
    value: 'Lives in Austin with Biscuit',
    validFrom: null,
    validTo: null,
    learnedAt: NOW,
    retiredAt: null,
    supersededBy: null,
    sourceEpisodeId: null,
    source: 'after_call',
    provenance: 'user_said',
    confidence: 0.9,
    sensitive: false,
    forgottenAt: null,
    lastConfirmedAt: NOW,
    ...overrides,
  };
}

function makeFakeFirestore() {
  const written = new Map<string, Record<string, unknown>>();
  const docRef = (path: string) => ({
    id: path.split('/').pop() ?? 'id',
    path,
    get: async () => ({
      exists: path.startsWith('bogle_users/') && !path.includes('/facts/'),
      id: path.split('/').pop() ?? 'id',
      data: () => ({}),
    }),
  });
  const queryStub = () => ({
    where: () => queryStub(),
    limit: () => queryStub(),
    get: async () => ({ docs: [] }),
  });
  const db = {
    collection: (col: string) => ({
      doc: (uid: string) => ({
        ...docRef(`${col}/${uid}`),
        collection: (sub: string) => ({
          doc: (id: string) => docRef(`${col}/${uid}/${sub}/${id}`),
          where: () => queryStub(),
          limit: () => queryStub(),
        }),
      }),
    }),
    runTransaction: async <T>(fn: (tx: unknown) => Promise<T>) =>
      fn({
        get: async (target: { get?: () => Promise<unknown> }) =>
          typeof target.get === 'function' ? target.get() : { exists: false, docs: [] },
        set: (ref: { path: string }, data: Record<string, unknown>) => {
          written.set(ref.path, data);
        },
      }),
  };
  return { db: db as unknown as Firestore, written };
}

describe('fact-domain (W1): v1/v2 records, toFact validation, and write-time stamping', () => {
  it('classifies legacy v1 Facts and v2 OntologyEdge/Hyperedge/Prediction', () => {
    const legacyMoney = makeLegacyV1Fact({
      attribute: 'other',
      value: 'Saving $500 monthly into emergency fund',
    });
    expect(legacyMoney.domain).toBeUndefined();
    expect(resolveRecordDomain(legacyMoney)).toBe('money');

    const temporal: BiTemporalWindow = {
      validFrom: NOW,
      validTo: null,
      eventDate: '2026-12-15',
      recordedAt: NOW,
      supersededAt: null,
      lastConfirmedAt: NOW,
      callerTimeZone: 'America/New_York',
      temporalCertainty: 'exact',
    };
    const belief: BeliefPosterior = {
      mean: 0.9,
      variance: 0.02,
      observationCount: 2,
      calibrationBucket: 'direct_confirmed',
    };
    const provenance: ProvenanceSpan = {
      speaker: 'caller',
      personaId: 'ferni',
      sourceKind: 'voice_turn',
      sessionId: 'sess_sam_1',
      turnId: 'turn_4',
      utteredAt: NOW,
      charSpan: null,
      quoteHash: null,
      quotePreview: null,
      externalUri: null,
      kind: 'claim',
    };

    const edge: OntologyEdge = {
      id: asEdgeId('edg_sam_mia_00000001'),
      v: ONTOLOGY_SCHEMA_VERSION,
      userId: 'sam-rivera-uid',
      sourceId: asEntityId('ent_sam_000000000001'),
      targetId: asEntityId('ent_mia_000000000002'),
      predicate: 'partner_of',
      views: ['entity'],
      domain: 'general',
      qualifier: null,
      temporal,
      strength: 0.9,
      belief,
      valence: 0.7,
      sensitivity: 'ordinary',
      supportingClaimIds: [],
      provenance,
      forgottenAt: null,
    };
    expect(classifyFactDomain(edge)).toBe('people');

    const hyperedge: OntologyHyperedge = {
      id: asHyperedgeId('hyp_sam_bp_000000001'),
      v: ONTOLOGY_SCHEMA_VERSION,
      userId: 'sam-rivera-uid',
      eventConceptId: asConceptId('con_checkup_00000001'),
      trigger: 'quarterly blood pressure check',
      summary: 'Sam Rivera visited clinic for blood pressure follow-up',
      roles: [{ role: 'agent', entityId: asEntityId('ent_sam_000000000001') }],
      temporal,
      lifecycle: 'upcoming',
      domain: 'dates',
      topicIds: [],
      affect: { primaryEmotion: 'anxious', valence: -0.2, intensity: 0.4 },
      parentHyperedgeId: null,
      causalPrevIds: [],
      causalNextIds: [],
      evidenceClaimIds: [],
      sensitivity: 'ordinary',
      belief,
      provenance,
      embedding: null,
      forgottenAt: null,
    };
    expect(classifyFactDomain(hyperedge)).toBe('health');

    const prediction: OntologyPrediction = {
      id: asPredictionId('prd_sam_visa_0000001'),
      v: ONTOLOGY_SCHEMA_VERSION,
      userId: 'sam-rivera-uid',
      kind: 'Risk',
      horizon: 'near_term',
      domain: 'general',
      summary: 'Credit card payment crunch before January rent',
      rationale: 'Two overlapping bills and high Visa balance',
      targetEntityIds: [],
      targetHyperedgeIds: [],
      evidenceClaimIds: [],
      causalEdgeIds: [],
      dreamRunId: null,
      confidence: 0.8,
      belief,
      targetWindow: { startAt: NOW, endAt: '2027-01-15T00:00:00.000Z' },
      intervention: {
        channel: 'in_call_when_relevant',
        ownerPersonaId: 'peter-john',
        framingHint: 'review monthly budget together',
        optimalWindow: { startAt: NOW, endAt: '2027-01-10T00:00:00.000Z' },
        urgency: 0.7,
        expectedValue: 0.8,
        requiresFocusClear: false,
      },
      status: 'active',
      outcome: null,
      sensitivity: 'ordinary',
      createdAt: NOW,
      updatedAt: NOW,
      forgottenAt: null,
    };
    expect(classifyFactDomain(prediction)).toBe('money');
  });

  it('validates money_note and optional domain in toFact strictly', () => {
    const { id, ...raw } = makeLegacyV1Fact({
      attribute: 'money_note',
      value: 'Emergency fund target is $15,000',
      domain: 'money',
    });
    const parsed = toFact(id, raw);
    expect(parsed?.attribute).toBe('money_note');
    expect(parsed?.domain).toBe('money');
    expect(toFact(id, { ...raw, domain: 'not_a_domain' })).toBeNull();
  });

  it('keeps FACT_DOMAIN=off writes byte-identical and stamps domain when FACT_DOMAIN=on', async () => {
    const offFixture = makeFakeFirestore();
    const resOff = await proposeFact(
      offFixture.db,
      'sam-rivera-uid',
      {
        subjectId: 'self',
        attribute: 'money_note',
        value: 'Budgeting $600 monthly for groceries',
        source: 'after_call',
        provenance: 'user_said',
        sourceKey: 'sess_1:1',
        at: new Date(NOW),
      },
      { MEMORY_FACTS: 'on', FACT_DOMAIN: 'off' }
    );
    expect(resOff.ok).toBe(true);
    const storedOff = [...offFixture.written.values()][0];
    expect(storedOff).toBeDefined();
    expect(Object.hasOwn(storedOff, 'domain')).toBe(false);

    const onFixture = makeFakeFirestore();
    const resOn = await proposeFact(
      onFixture.db,
      'sam-rivera-uid',
      {
        subjectId: 'self',
        attribute: 'money_note',
        value: 'Budgeting $600 monthly for groceries',
        source: 'after_call',
        provenance: 'user_said',
        sourceKey: 'sess_1:2',
        at: new Date(NOW),
      },
      { MEMORY_FACTS: 'on', FACT_DOMAIN: 'on' }
    );
    expect(resOn.ok).toBe(true);
    const storedOn = [...onFixture.written.values()][0];
    expect(storedOn.domain).toBe('money');

    const untouched = makeLegacyV1Fact();
    expect(stampRecordDomain(untouched, false)).toBe(untouched);
    expect(stampRecordDomain(untouched, true).domain).toBe('general');
  });
});
