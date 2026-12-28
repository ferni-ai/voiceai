/**
 * Tests for cosine clustering, k-anonymous global MKB promotion
 * (`distinctCallers >= 10`, zero PII), fail-closed DAG cycle rejection during
 * promotion, and `user_custom` promotion.
 *
 * Fictional fixtures only (Sam Rivera, Mia, Biscuit, 555-0142, example.com).
 */

import { describe, expect, it } from 'vitest';
import { fakeFirestore } from '../../../services/stores/__tests__/fake-firestore.js';
import { firestoreOntologyConceptStore } from '../adapters/firestore/concept-store.js';
import type { OntologyConcept } from '../domain/concept.js';
import { CORE_SEED_CONCEPTS } from '../domain/core-seed-concepts.js';
import { asConceptId, type ConceptId } from '../domain/primitives.js';
import {
  MIN_GLOBAL_DISTINCT_CALLERS,
  clusterObservations,
  type ConceptObservation,
} from '../use-cases/concept-clustering.js';
import { cosineSimilarity } from '../../domain/vector-similarity.js';
import { promoteGlobalConcept, promoteUserConcept } from '../use-cases/concept-promotion.js';

const ON = { ONTOLOGY_CONCEPT_EVOLUTION: 'on' };
const UID = 'u-sam-rivera';
const T1 = new Date('2026-12-09T10:00:00.000Z');
const T2 = new Date('2026-12-09T11:00:00.000Z');

function makeObservations(
  label: string,
  callerCount: number,
  embedding: readonly number[],
  parentConceptIds: readonly ConceptId[] = [asConceptId('cnc_core:daily-routine')],
  domain: ConceptObservation['domain'] = 'health'
): ConceptObservation[] {
  return Array.from({ length: callerCount }, (_, idx) => ({
    label,
    callerHash: `caller_hash_${idx + 1}`,
    sessionId: `sess_${idx + 1}`,
    domain,
    coreEntityType: 'habit_pattern',
    embedding,
    observedAt: T1.toISOString(),
    parentConceptIds,
  }));
}

function liveStore() {
  const fake = fakeFirestore();
  return { ...fake, store: firestoreOntologyConceptStore(fake.db) };
}

describe('cosine clustering & k-anonymous global MKB promotion', () => {
  it('clusters similar embeddings and separates orthogonal clusters', () => {
    expect(cosineSimilarity([1, 0, 0], [1, 0, 0])).toBeCloseTo(1, 5);
    expect(cosineSimilarity([1, 0, 0], [0, 1, 0])).toBeCloseTo(0, 5);

    const obs = [
      ...makeObservations('morning-mobility', 6, [0.99, 0.14, 0]),
      ...makeObservations('morning-stretch', 5, [0.98, 0.19, 0]),
      ...makeObservations(
        'budget-review',
        4,
        [0, 0, 1],
        [asConceptId('cnc_core:financial-health')],
        'money'
      ),
    ];
    const clusters = clusterObservations(obs, 0.82);
    expect(clusters).toHaveLength(2);
    const mobility = clusters.find((c) => c.domain === 'health');
    expect(mobility?.instanceCount).toBe(11);
    expect(mobility?.semanticCoherence).toBeGreaterThan(0.95);
  });

  it('blocks distinctCallers < 10, rejects PII/names/quotes, and promotes clean >= 10 candidates', async () => {
    const { store, docs } = liveStore();
    expect(MIN_GLOBAL_DISTINCT_CALLERS).toBe(10);

    const underK = await promoteGlobalConcept(
      store,
      CORE_SEED_CONCEPTS,
      {
        label: 'morning-mobility-routine',
        domain: 'health',
        coreEntityType: 'habit_pattern',
        relations: [
          { kind: 'is_a', targetConceptId: asConceptId('cnc_core:daily-routine'), weight: 0.9 },
        ],
        prototypeEmbedding: [0.9, 0.4, 0.1],
        instanceCount: 14,
        distinctCallers: 9,
        semanticCoherence: 0.91,
        lastObservedAt: T1.toISOString(),
      },
      { at: T1, env: ON }
    );
    expect(underK).toEqual({ ok: false, reason: 'k_anonymity_not_met' });

    const piiCandidates = [
      { label: 'sam@example.com', displayName: 'Email Routine' },
      { label: 'call-555-0142', displayName: 'Phone Routine' },
      { label: 'my-sister-mia', displayName: 'Family Checkin' },
      { label: 'morning-walk', displayName: 'Sam Rivera Routine' },
      { label: 'evening-note', description: 'Caller said "I feel exhausted after work"' },
      { label: 'pet-care', displayName: 'Walking Biscuit Daily' },
    ];
    const piiResults = await Promise.all(
      piiCandidates.map((bad) =>
        promoteGlobalConcept(
          store,
          CORE_SEED_CONCEPTS,
          {
            label: bad.label,
            displayName: bad.displayName,
            description: bad.description,
            domain: 'general',
            coreEntityType: 'habit_pattern',
            relations: [],
            prototypeEmbedding: [1, 0, 0],
            instanceCount: 15,
            distinctCallers: 12,
            semanticCoherence: 0.93,
            lastObservedAt: T1.toISOString(),
          },
          { at: T1, env: ON, blockedPiiTerms: ['Sam Rivera', 'Mia', 'Biscuit'] }
        )
      )
    );
    for (const res of piiResults) expect(res).toEqual({ ok: false, reason: 'pii_detected' });
    expect(docs.size).toBe(0);

    const promoted = await promoteGlobalConcept(
      store,
      CORE_SEED_CONCEPTS,
      {
        label: 'morning-mobility-routine',
        domain: 'health',
        coreEntityType: 'habit_pattern',
        relations: [
          { kind: 'is_a', targetConceptId: asConceptId('cnc_core:physical-fitness'), weight: 0.9 },
          {
            kind: 'part_of',
            targetConceptId: asConceptId('cnc_core:morning-ritual'),
            weight: 0.85,
          },
        ],
        prototypeEmbedding: [0.9, 0.4, 0.1],
        instanceCount: 18,
        distinctCallers: 10,
        semanticCoherence: 0.92,
        lastObservedAt: T1.toISOString(),
      },
      { at: T1, env: ON, blockedPiiTerms: ['Sam Rivera', 'Mia', 'Biscuit'] }
    );
    expect(promoted.ok).toBe(true);
    if (promoted.ok) {
      expect(promoted.concept.scope).toBe('global_mkb');
      expect(promoted.concept.ownerUserId).toBeNull();
      expect(promoted.concept.stats.distinctCallers).toBe(10);
      expect(await store.getGlobalConcept(promoted.concept.id, 1)).toEqual(promoted.concept);
    }
  });

  it('fails closed on DAG cycle injection during promotion and promotes valid user_custom concepts', async () => {
    const { store } = liveStore();
    const baseSpec = {
      domain: 'general' as const,
      coreEntityType: 'habit_pattern' as const,
      instanceCount: 12,
      distinctCallers: 10,
      semanticCoherence: 0.9,
      lastObservedAt: T1.toISOString(),
    };
    const first = await promoteGlobalConcept(
      store,
      CORE_SEED_CONCEPTS,
      { ...baseSpec, label: 'cycle-parent', relations: [], prototypeEmbedding: [1, 0, 0] },
      { at: T1, env: ON }
    );
    if (!first.ok) throw new Error('setup failed');

    const probe = await promoteGlobalConcept(
      store,
      CORE_SEED_CONCEPTS,
      {
        ...baseSpec,
        label: 'cycle-child',
        relations: [{ kind: 'is_a', targetConceptId: first.concept.id, weight: 0.9 }],
        prototypeEmbedding: [0, 1, 0],
      },
      { at: T1, env: ON }
    );
    if (!probe.ok) throw new Error('probe failed');

    const poisonedParent: OntologyConcept = {
      ...first.concept,
      relations: [{ kind: 'part_of', targetConceptId: probe.concept.id, weight: 0.9 }],
    };
    const rejected = await promoteGlobalConcept(
      store,
      [...CORE_SEED_CONCEPTS, poisonedParent],
      {
        ...baseSpec,
        label: 'cycle-child',
        relations: [{ kind: 'is_a', targetConceptId: poisonedParent.id, weight: 0.9 }],
        prototypeEmbedding: [0, 1, 0],
      },
      { at: T2, env: ON }
    );
    expect(rejected).toEqual({ ok: false, reason: 'dag_cycle' });

    const blockedForgotten = await promoteUserConcept(
      store,
      UID,
      CORE_SEED_CONCEPTS,
      {
        label: 'sunday-reset',
        domain: 'practice',
        coreEntityType: 'habit_pattern',
        relations: [],
        prototypeEmbedding: [0.5, 0.5, 0],
        instanceCount: 4,
        distinctSessions: 3,
        semanticCoherence: 0.88,
        lastObservedAt: T1.toISOString(),
        forgottenTopics: ['sunday reset'],
      },
      { at: T1, env: ON }
    );
    expect(blockedForgotten).toEqual({ ok: false, reason: 'forgotten_collision' });

    const userRes = await promoteUserConcept(
      store,
      UID,
      CORE_SEED_CONCEPTS,
      {
        label: 'sunday-reset',
        domain: 'practice',
        coreEntityType: 'habit_pattern',
        relations: [
          { kind: 'is_a', targetConceptId: asConceptId('cnc_core:daily-routine'), weight: 0.9 },
        ],
        prototypeEmbedding: [0.5, 0.5, 0],
        instanceCount: 4,
        distinctSessions: 3,
        semanticCoherence: 0.88,
        lastObservedAt: T1.toISOString(),
      },
      { at: T1, env: ON }
    );
    expect(userRes.ok).toBe(true);
    if (userRes.ok) {
      expect(await store.getUserConcept(UID, userRes.concept.id)).toEqual(userRes.concept);
    }
  });
});
