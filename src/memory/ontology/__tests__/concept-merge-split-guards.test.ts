/**
 * Regression tests for split/merge interaction safety:
 * - `splitConcept` -> `runWeeklyConceptEvolution` -> `buildConceptRedirectTable`
 *   never re-merges a child back into its split parent and never stack-overflows.
 * - `mergeConcepts` rejects merging from or into a `split` concept and fails
 *   closed on `cycle_detected` / `max_hops_exceeded` redirect targets.
 * - `runAutoMergePass` cleanly breaks when `loser.id === a.id` and refreshes
 *   repointed IDs across multi-concept merges.
 *
 * Fictional fixtures only (Sam Rivera, Mia, Biscuit, 555-0142, example.com).
 */

import { describe, expect, it } from 'vitest';
import { fakeFirestore } from '../../../services/stores/__tests__/fake-firestore.js';
import { firestoreOntologyConceptStore } from '../adapters/firestore/concept-store.js';
import type { OntologyConcept } from '../domain/concept.js';
import { buildConceptRedirectTable } from '../domain/concept-lattice.js';
import { CORE_SEED_CONCEPTS } from '../domain/core-seed-concepts.js';
import { ONTOLOGY_SCHEMA_VERSION, asConceptId } from '../domain/primitives.js';
import { runWeeklyConceptEvolution } from '../use-cases/concept-evolution.js';
import { mergeConcepts, splitConcept } from '../use-cases/concept-merge-split.js';
import { promoteGlobalConcept } from '../use-cases/concept-promotion.js';

const ON = { ONTOLOGY_CONCEPT_EVOLUTION: 'on' };
const T1 = new Date('2026-12-09T10:00:00.000Z');
const T2 = new Date('2026-12-09T11:00:00.000Z');
const T3 = new Date('2026-12-09T12:00:00.000Z');

function liveStore() {
  const fake = fakeFirestore();
  return { ...fake, store: firestoreOntologyConceptStore(fake.db) };
}

function makeSyntheticConcept(
  id: string,
  overrides: Partial<OntologyConcept> = {}
): OntologyConcept {
  const ts = T1.toISOString();
  return {
    v: ONTOLOGY_SCHEMA_VERSION,
    id: asConceptId(id),
    scope: 'global_mkb',
    ownerUserId: null,
    schemaEpoch: 1,
    slug: id.replace(/[^a-z0-9]+/gi, '-').toLowerCase(),
    displayName: 'Synthetic Concept',
    description: 'Synthetic test concept.',
    coreEntityType: 'habit_pattern',
    relations: [],
    slots: [],
    defaultDomain: 'health',
    defaultSensitivity: 'ordinary',
    prototypeEmbedding: [0.8, 0.6, 0],
    lifecycle: 'active',
    mergedIntoConceptId: null,
    splitIntoConceptIds: [],
    stats: { instanceCount: 15, distinctCallers: 10, semanticCoherence: 0.9, lastObservedAt: ts },
    createdAt: ts,
    updatedAt: ts,
    ...overrides,
  };
}

describe('splitConcept + runWeeklyConceptEvolution + mergeConcepts fail-closed guards', () => {
  it('never re-merges a split child into its split parent and keeps buildConceptRedirectTable acyclic', async () => {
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

    const split = await splitConcept(
      store,
      [...CORE_SEED_CONCEPTS, base.concept],
      base.concept.id,
      [
        {
          slug: 'trail-running',
          displayName: 'Trail Running',
          description: 'Off-road running on dirt or mountain trails.',
          prototypeEmbedding: [0.8, 0.6, 0],
        },
        {
          slug: 'road-cycling',
          displayName: 'Road Cycling',
          description: 'Endurance cycling on paved routes.',
          prototypeEmbedding: [0, 0, 1],
        },
      ],
      { at: T2, env: ON }
    );
    if (!split.ok) throw new Error('split failed');

    const summary = await runWeeklyConceptEvolution(store, { observations: [], at: T3 }, ON);
    expect(summary.ok).toBe(true);
    if (summary.ok) {
      expect(summary.mergedCount).toBe(0);
    }

    const persisted = await store.listGlobalConcepts({ epoch: 1, includeMerged: true });
    const table = buildConceptRedirectTable([...CORE_SEED_CONCEPTS, ...persisted]);
    expect(table.get(base.concept.id)).toEqual({
      status: 'split',
      originalConceptId: base.concept.id,
      splitConceptIds: split.children.map((c) => c.id),
      targetIds: split.children.map((c) => c.id),
      hops: 0,
    });
  });

  it('rejects merging from/into split concepts and fails closed on cyclic or over-hop winner targets', async () => {
    const { store } = liveStore();
    const childA = makeSyntheticConcept('cnc_guard_child_a');
    const childB = makeSyntheticConcept('cnc_guard_child_b');
    const splitParent = makeSyntheticConcept('cnc_guard_split', {
      lifecycle: 'split',
      splitIntoConceptIds: [childA.id, childB.id],
    });
    const active = makeSyntheticConcept('cnc_guard_active');
    const lattice = [...CORE_SEED_CONCEPTS, splitParent, childA, childB, active];

    expect(
      await mergeConcepts(store, lattice, childA.id, splitParent.id, { at: T2, env: ON })
    ).toEqual({ ok: false, reason: 'cannot_merge_split' });

    expect(
      await mergeConcepts(store, lattice, splitParent.id, active.id, { at: T2, env: ON })
    ).toEqual({ ok: false, reason: 'cannot_merge_split' });

    // Cyclic winner redirect fails closed (never falls back to winner.id)
    const cyc1 = makeSyntheticConcept('cnc_guard_cyc1', {
      lifecycle: 'merged',
      mergedIntoConceptId: asConceptId('cnc_guard_cyc2'),
    });
    const cyc2 = makeSyntheticConcept('cnc_guard_cyc2', {
      lifecycle: 'merged',
      mergedIntoConceptId: asConceptId('cnc_guard_cyc1'),
    });
    expect(
      await mergeConcepts(store, [...lattice, cyc1, cyc2], active.id, cyc1.id, { at: T2, env: ON })
    ).toEqual({ ok: false, reason: 'redirect_cycle' });

    // Chain exceeding MAX_CONCEPT_REDIRECT_HOPS (16) fails closed with max_hops_exceeded
    const chain: OntologyConcept[] = Array.from({ length: 18 }, (_, i) =>
      makeSyntheticConcept(`cnc_hop_${i}`, {
        lifecycle: i < 17 ? 'merged' : 'active',
        mergedIntoConceptId: i < 17 ? asConceptId(`cnc_hop_${i + 1}`) : null,
      })
    );
    const headId = chain[0]?.id ?? asConceptId('cnc_hop_0');
    expect(
      await mergeConcepts(store, [...lattice, ...chain], active.id, headId, {
        at: T2,
        env: ON,
      })
    ).toEqual({ ok: false, reason: 'max_hops_exceeded' });
  });

  it('auto-merges 3 near-duplicate global concepts without double-merging an already-lost concept', async () => {
    const { store } = liveStore();
    const mk = (label: string, count: number) =>
      promoteGlobalConcept(
        store,
        CORE_SEED_CONCEPTS,
        {
          label,
          domain: 'health',
          coreEntityType: 'habit_pattern',
          relations: [],
          prototypeEmbedding: [1, 0, 0],
          instanceCount: count,
          distinctCallers: 12,
          semanticCoherence: 0.94,
          lastObservedAt: T1.toISOString(),
        },
        { at: T1, env: ON }
      );

    // First concept has smallest count so loser.id === a.id on first merge (triggers inner break)
    const a = await mk('evening-stretch-a', 10);
    const b = await mk('evening-stretch-b', 20);
    const c = await mk('evening-stretch-c', 30);
    if (!a.ok || !b.ok || !c.ok) throw new Error('setup failed');

    const summary = await runWeeklyConceptEvolution(store, { observations: [], at: T2 }, ON);
    expect(summary.ok).toBe(true);
    if (summary.ok) {
      expect(summary.mergedCount).toBe(2);
    }

    const persisted = await store.listGlobalConcepts({ epoch: 1, includeMerged: true });
    const table = buildConceptRedirectTable([...CORE_SEED_CONCEPTS, ...persisted]);
    for (const id of [a.concept.id, b.concept.id, c.concept.id]) {
      const res = table.get(id);
      expect(res?.status === 'active' || res?.status === 'merged').toBe(true);
      if (res && (res.status === 'active' || res.status === 'merged')) {
        expect(res.targetIds).toEqual([c.concept.id]);
        expect(res.hops).toBeLessThanOrEqual(1);
      }
    }
  });
});
