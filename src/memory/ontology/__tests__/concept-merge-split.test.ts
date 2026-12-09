/**
 * Integration tests for non-destructive O(1) merge & split redirects preserving
 * 100% readability of historical claims, plus weekly offline consolidation.
 *
 * Fictional fixtures only (Sam Rivera, Mia, Biscuit, 555-0142, example.com).
 */

import { describe, expect, it } from 'vitest';
import { fakeFirestore } from '../../../services/stores/__tests__/fake-firestore.js';
import { firestoreOntologyConceptStore } from '../adapters/firestore/concept-store.js';
import { validateConceptDag } from '../domain/concept.js';
import { buildConceptRedirectTable } from '../domain/concept-lattice.js';
import { CORE_SEED_CONCEPTS } from '../domain/core-seed-concepts.js';
import { asConceptId, type ConceptId } from '../domain/primitives.js';
import type { ConceptObservation } from '../use-cases/concept-clustering.js';
import { runWeeklyConceptEvolution } from '../use-cases/concept-evolution.js';
import { mergeConcepts, splitConcept } from '../use-cases/concept-merge-split.js';
import { promoteGlobalConcept } from '../use-cases/concept-promotion.js';

const ON = { ONTOLOGY_CONCEPT_EVOLUTION: 'on' };
const T1 = new Date('2026-12-09T10:00:00.000Z');
const T2 = new Date('2026-12-09T11:00:00.000Z');
const T3 = new Date('2026-12-09T12:00:00.000Z');

interface HistoricalClaimFixture {
  readonly id: string;
  readonly conceptId: ConceptId;
  readonly value: string;
}

function makeObservations(
  label: string,
  callerCount: number,
  embedding: readonly number[],
  parentConceptIds: readonly ConceptId[],
  domain: ConceptObservation['domain']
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

describe('non-destructive O(1) merge & split redirects preserving 100% historical claim readability', () => {
  it('merges concepts with O(1) redirect + path compression and resolves 100% of historical claims', async () => {
    const { store } = liveStore();
    const mk = (label: string, vec: readonly number[], count: number) =>
      promoteGlobalConcept(
        store,
        CORE_SEED_CONCEPTS,
        {
          label,
          domain: 'health',
          coreEntityType: 'habit_pattern',
          relations: [
            {
              kind: 'is_a',
              targetConceptId: asConceptId('cnc_core:physical-fitness'),
              weight: 0.9,
            },
          ],
          prototypeEmbedding: vec,
          instanceCount: count,
          distinctCallers: 11,
          semanticCoherence: 0.92,
          lastObservedAt: T1.toISOString(),
        },
        { at: T1, env: ON }
      );

    const c1 = await mk('jogging-habit', [0.99, 0.1, 0], 10);
    const c2 = await mk('running-routine', [0.99, 0.11, 0], 20);
    const c3 = await mk('endurance-running', [0.99, 0.12, 0], 35);
    if (!c1.ok || !c2.ok || !c3.ok) throw new Error('setup failed');

    const historicalClaims: readonly HistoricalClaimFixture[] = [
      { id: 'clm_1', conceptId: c1.concept.id, value: '30 min jog' },
      { id: 'clm_2', conceptId: c2.concept.id, value: '5k morning run' },
      { id: 'clm_3', conceptId: c3.concept.id, value: 'half marathon prep' },
    ];

    const lattice1 = [...CORE_SEED_CONCEPTS, c1.concept, c2.concept, c3.concept];
    const m1 = await mergeConcepts(store, lattice1, c1.concept.id, c2.concept.id, {
      at: T2,
      env: ON,
    });
    expect(m1.ok).toBe(true);
    if (!m1.ok) throw new Error('m1 failed');
    expect(m1.loser.mergedIntoConceptId).toBe(c2.concept.id);

    const lattice2 = [...CORE_SEED_CONCEPTS, m1.loser, m1.winner, c3.concept];
    const m2 = await mergeConcepts(store, lattice2, c2.concept.id, c3.concept.id, {
      at: T3,
      env: ON,
    });
    expect(m2.ok).toBe(true);
    if (!m2.ok) throw new Error('m2 failed');
    expect(m2.repointedIds).toEqual([c1.concept.id]);

    const persistedGlobal = await store.listGlobalConcepts({ epoch: 1, includeMerged: true });
    const redirectTable = buildConceptRedirectTable([...CORE_SEED_CONCEPTS, ...persistedGlobal]);
    for (const claim of historicalClaims) {
      const resolved = redirectTable.get(claim.conceptId);
      expect(resolved?.status === 'active' || resolved?.status === 'merged').toBe(true);
      if (resolved && (resolved.status === 'active' || resolved.status === 'merged')) {
        expect(resolved.targetIds).toEqual([c3.concept.id]);
        expect(resolved.hops).toBeLessThanOrEqual(1);
      }
    }

    const coreMerge = await mergeConcepts(
      store,
      lattice1,
      asConceptId('cnc_core:physical-fitness'),
      c3.concept.id,
      { at: T3, env: ON }
    );
    expect(coreMerge).toEqual({ ok: false, reason: 'cannot_merge_core_seed' });
  });

  it('splits a concept into child sub-concepts with O(1) splitIntoConceptIds preserving historical claim readability', async () => {
    const { store } = liveStore();
    const base = await promoteGlobalConcept(
      store,
      CORE_SEED_CONCEPTS,
      {
        label: 'outdoor-cardio',
        domain: 'health',
        coreEntityType: 'habit_pattern',
        relations: [
          { kind: 'is_a', targetConceptId: asConceptId('cnc_core:physical-fitness'), weight: 0.9 },
        ],
        prototypeEmbedding: [0.8, 0.6, 0],
        instanceCount: 25,
        distinctCallers: 15,
        semanticCoherence: 0.86,
        lastObservedAt: T1.toISOString(),
      },
      { at: T1, env: ON }
    );
    if (!base.ok) throw new Error('setup failed');

    const historicalClaim: HistoricalClaimFixture = {
      id: 'clm_hist_cardio',
      conceptId: base.concept.id,
      value: 'Saturday morning outdoor workout',
    };

    const split = await splitConcept(
      store,
      [...CORE_SEED_CONCEPTS, base.concept],
      base.concept.id,
      [
        {
          slug: 'trail-running',
          displayName: 'Trail Running',
          description: 'Off-road running on dirt or mountain trails.',
        },
        {
          slug: 'road-cycling',
          displayName: 'Road Cycling',
          description: 'Endurance cycling on paved routes.',
        },
      ],
      { at: T2, env: ON }
    );
    expect(split.ok).toBe(true);
    if (!split.ok) throw new Error('split failed');
    expect(split.parent.lifecycle).toBe('split');
    expect(split.parent.splitIntoConceptIds).toHaveLength(2);
    expect(split.children).toHaveLength(2);

    const persisted = await store.listGlobalConcepts({ epoch: 1, includeMerged: true });
    expect(validateConceptDag([...CORE_SEED_CONCEPTS, ...persisted])).toEqual({ valid: true });

    const redirectTable = buildConceptRedirectTable([...CORE_SEED_CONCEPTS, ...persisted]);
    expect(redirectTable.get(historicalClaim.conceptId)).toEqual({
      status: 'split',
      originalConceptId: base.concept.id,
      splitConceptIds: split.children.map((c) => c.id),
      targetIds: split.children.map((c) => c.id),
      hops: 0,
    });
  });

  it('runs weekly offline consolidation: promotes clean >=10 clusters, blocks <10 & PII, and auto-merges duplicates', async () => {
    const { store } = liveStore();
    await promoteGlobalConcept(
      store,
      CORE_SEED_CONCEPTS,
      {
        label: 'breathwork-reset',
        domain: 'practice',
        coreEntityType: 'habit_pattern',
        relations: [
          {
            kind: 'is_a',
            targetConceptId: asConceptId('cnc_core:mindfulness-practice'),
            weight: 0.9,
          },
        ],
        prototypeEmbedding: [0, 1, 0],
        instanceCount: 30,
        distinctCallers: 14,
        semanticCoherence: 0.94,
        lastObservedAt: T1.toISOString(),
      },
      { at: T1, env: ON }
    );

    const observations: ConceptObservation[] = [
      ...makeObservations(
        'box-breathing-break',
        11,
        [0.05, 0.998, 0],
        [asConceptId('cnc_core:mindfulness-practice')],
        'practice'
      ),
      ...makeObservations(
        'niche-rare-label',
        6,
        [1, 0, 0],
        [asConceptId('cnc_core:daily-routine')],
        'health'
      ),
      ...makeObservations(
        'sam@example.com',
        12,
        [0, 0, 1],
        [asConceptId('cnc_core:daily-routine')],
        'general'
      ),
    ];

    const summary = await runWeeklyConceptEvolution(
      store,
      { observations, at: T2, blockedPiiTerms: ['Sam Rivera', 'Mia', 'Biscuit'] },
      ON
    );
    expect(summary.ok).toBe(true);
    if (summary.ok) {
      expect(summary.clustersEvaluated).toBe(3);
      expect(summary.promotedGlobalCount).toBe(1);
      expect(summary.rejectedKAnonymity).toBe(1);
      expect(summary.rejectedPii).toBe(1);
      expect(summary.mergedCount).toBe(1);
    }
  });
});
