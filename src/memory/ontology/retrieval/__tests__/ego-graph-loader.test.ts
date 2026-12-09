/**
 * Tests for bounded 2-hop ego-graph loading, bi-temporal `asOf` filtering,
 * forgotten/retracted/low-confidence exclusion, optional Wave-3 `visibilityFilter`,
 * and compiled `ontology_snapshots/ego_v2` single-doc call-start loading.
 *
 * Fictional fixtures only (Sam Rivera, Mia, Biscuit, 555-0142, example.com).
 */

import { describe, expect, it, vi } from 'vitest';
import { fakeFirestore } from '../../../../services/stores/__tests__/fake-firestore.js';
import {
  asEntityId,
  compileEgoSnapshot,
  EGO_SNAPSHOT_DOC_ID,
  EGO_SNAPSHOT_MAX_BYTES,
  firestoreEgoSnapshotStore,
  loadEgoGraph,
  toEgoSnapshotV2,
  type OntologyEntityStore,
  type OntologyGraphStore,
  type OntologyPredictionStore,
} from '../../index.js';
import {
  makeEdge,
  makeEntity,
  makeHyperedge,
  makePrediction,
  T0_ISO,
  T1_ISO,
  T2_ISO,
  T3_ISO,
  TEST_UID,
} from './retrieval-test-fixtures.js';

const ON = { EGO_GRAPH_RETRIEVAL: 'on' };

function makeInMemoryStores(seed: {
  entities?: ReturnType<typeof makeEntity>[];
  edges?: ReturnType<typeof makeEdge>[];
  hyperedges?: ReturnType<typeof makeHyperedge>[];
  predictions?: ReturnType<typeof makePrediction>[];
}) {
  const entities = seed.entities ?? [];
  const edges = seed.edges ?? [];
  const hyperedges = seed.hyperedges ?? [];
  const predictions = seed.predictions ?? [];

  const entityStore: OntologyEntityStore = {
    getById: vi.fn(async (_u, id) => entities.find((e) => e.id === id) ?? null),
    getByCanonicalKey: vi.fn(async () => null),
    listByUser: vi.fn(async () => entities),
    runTransaction: vi.fn(),
  };
  const graphStore: OntologyGraphStore = {
    getEdgeById: vi.fn(async () => null),
    listEdges: vi.fn(async () => edges),
    listEdgesBySupportingClaim: vi.fn(async () => []),
    getHyperedgeById: vi.fn(async () => null),
    listHyperedges: vi.fn(async () => hyperedges),
    listHyperedgesByEvidenceClaim: vi.fn(async () => []),
    getTopicById: vi.fn(async () => null),
    getTopicBySlug: vi.fn(async () => null),
    listTopics: vi.fn(async () => []),
    runTransaction: vi.fn(),
  };
  const predictionStore: OntologyPredictionStore = {
    getById: vi.fn(async () => null),
    listByUser: vi.fn(async () => predictions),
    listByEvidenceClaim: vi.fn(async () => []),
    runTransaction: vi.fn(),
  };
  return { entityStore, graphStore, predictionStore };
}

describe('Bounded 2-hop ego-graph loader', () => {
  it('enforces hard 2-hop boundary and fan-out caps (excludes 3-hop nodes)', async () => {
    const entities = [
      makeEntity('ent_sam', 'Sam Rivera'),
      makeEntity('ent_h1_a', 'Mia'),
      makeEntity('ent_h1_b', 'Biscuit', { type: 'artifact' }),
      makeEntity('ent_h1_c', 'Northwind', { type: 'organization' }),
      makeEntity('ent_h2_a', 'Austin Clinic', { type: 'place' }),
      makeEntity('ent_h2_b', 'Dr Park'),
      makeEntity('ent_h3_far', 'Distant Node'),
    ];
    const edges = [
      makeEdge('edg_1', 'ent_sam', 'ent_h1_a', 'friend_of', { strength: 0.95 }),
      makeEdge('edg_2', 'ent_sam', 'ent_h1_b', 'owns', { strength: 0.9 }),
      makeEdge('edg_3', 'ent_sam', 'ent_h1_c', 'works_at', { strength: 0.4 }),
      makeEdge('edg_4', 'ent_h1_a', 'ent_h2_a', 'located_at', { strength: 0.85 }),
      makeEdge('edg_5', 'ent_h1_b', 'ent_h2_b', 'knows', { strength: 0.8 }),
      makeEdge('edg_6', 'ent_h2_a', 'ent_h3_far', 'knows', { strength: 0.99 }),
    ];
    const stores = makeInMemoryStores({ entities, edges });

    const loaded = await loadEgoGraph(stores, TEST_UID, {
      seedEntityIds: [asEntityId('ent_sam')],
      asOf: T2_ISO,
      bounds: { maxHop1Nodes: 2, maxHop2Nodes: 2, maxNodes: 5, maxEdges: 10 },
    });

    const ids = loaded.entities.map((e) => e.id);
    expect(ids).toContain(asEntityId('ent_sam'));
    expect(ids).toContain(asEntityId('ent_h1_a'));
    expect(ids).toContain(asEntityId('ent_h1_b'));
    expect(ids).not.toContain(asEntityId('ent_h1_c')); // pruned by maxHop1Nodes=2
    expect(ids).toContain(asEntityId('ent_h2_a'));
    expect(ids).not.toContain(asEntityId('ent_h3_far')); // 3-hop excluded
    expect(loaded.hopByEntityId.get(asEntityId('ent_sam'))).toBe(0);
    expect(loaded.hopByEntityId.get(asEntityId('ent_h1_a'))).toBe(1);
    expect(loaded.hopByEntityId.get(asEntityId('ent_h2_a'))).toBe(2);
  });

  it('applies bi-temporal asOf filtering and excludes forgotten, retracted, and low-confidence items', async () => {
    const entities = [
      makeEntity('ent_sam', 'Sam Rivera'),
      makeEntity('ent_old_job', 'OldCorp', { type: 'organization' }),
      makeEntity('ent_new_job', 'Northwind', { type: 'organization' }),
      makeEntity('ent_forgotten', 'Forgotten Person', { forgottenAt: T1_ISO }),
      makeEntity('ent_retracted_tgt', 'Retracted Target'),
      makeEntity('ent_low_conf', 'Rumor Target'),
    ];
    const edges = [
      // Historical interval [Nov 1 .. Dec 1], superseded on Dec 1
      makeEdge('edg_old_job', 'ent_sam', 'ent_old_job', 'works_at', {
        validFrom: T0_ISO,
        validTo: T1_ISO,
        supersededAt: T1_ISO,
      }),
      // Current interval [Dec 1 .. null]
      makeEdge('edg_new_job', 'ent_sam', 'ent_new_job', 'works_at', {
        validFrom: T1_ISO,
        validTo: null,
      }),
      // Forgotten edge (ALWAYS excluded, even historically)
      makeEdge('edg_forgotten', 'ent_sam', 'ent_new_job', 'knows', {
        validFrom: T0_ISO,
        forgottenAt: T1_ISO,
      }),
      // Retracted edge (supersededAt set with validTo=null -> ALWAYS excluded)
      makeEdge('edg_retracted', 'ent_sam', 'ent_retracted_tgt', 'knows', {
        validFrom: T0_ISO,
        validTo: null,
        supersededAt: T1_ISO,
      }),
      // Low-confidence edge below minConfidence=0.3
      makeEdge('edg_low', 'ent_sam', 'ent_low_conf', 'correlates_with', {
        beliefMean: 0.12,
      }),
    ];
    const stores = makeInMemoryStores({ entities, edges });

    // Current query (Dec 9): sees new_job only; old_job expired; forgotten/retracted/low excluded
    const current = await loadEgoGraph(stores, TEST_UID, {
      seedEntityIds: [asEntityId('ent_sam')],
      asOf: T2_ISO,
      minConfidence: 0.3,
    });
    expect(current.edges.map((e) => e.id)).toEqual(['edg_new_job']);
    expect(current.entities.map((e) => e.id)).not.toContain(asEntityId('ent_forgotten'));

    // Point-in-time historical query (Nov 15): sees old_job, excludes future new_job & retracted/forgotten
    const historical = await loadEgoGraph(stores, TEST_UID, {
      seedEntityIds: [asEntityId('ent_sam')],
      asOf: '2026-11-15T10:00:00.000Z',
      minConfidence: 0.3,
    });
    expect(historical.edges.map((e) => e.id)).toEqual(['edg_old_job']);
  });

  it('applies optional Wave-3 visibilityFilter predicate across entities, edges, hyperedges, and predictions', async () => {
    const entities = [
      makeEntity('ent_sam', 'Sam Rivera', { domains: ['general'] }),
      makeEntity('ent_budget', 'Emergency Fund', { type: 'goal', domains: ['money'] }),
      makeEntity('ent_sleep', 'Sleep Routine', { type: 'habit_pattern', domains: ['health'] }),
    ];
    const edges = [
      makeEdge('edg_money', 'ent_sam', 'ent_budget', 'commits_to', { domain: 'money' }),
      makeEdge('edg_health', 'ent_sam', 'ent_sleep', 'advances', { domain: 'health' }),
    ];
    const hyperedges = [
      makeHyperedge(
        'hyp_money',
        'tax_review',
        'Reviewed savings account',
        [{ role: 'agent', entityId: asEntityId('ent_sam') }],
        { domain: 'money' }
      ),
      makeHyperedge(
        'hyp_health',
        'morning_run',
        'Ran 5k with Mia',
        [{ role: 'agent', entityId: asEntityId('ent_sam') }],
        { domain: 'health' }
      ),
    ];
    const predictions = [
      makePrediction('prd_money', 'Budget shortfall risk', ['ent_budget'], { domain: 'money' }),
      makePrediction('prd_health', 'Sleep streak milestone', ['ent_sleep'], { domain: 'health' }),
    ];
    const stores = makeInMemoryStores({ entities, edges, hyperedges, predictions });

    // Maya-like filter: allows general + health, denies money
    const loaded = await loadEgoGraph(stores, TEST_UID, {
      seedEntityIds: [asEntityId('ent_sam')],
      asOf: T2_ISO,
      visibilityFilter: (item) => item.domain !== 'money',
    });

    expect(loaded.entities.map((e) => e.id)).toEqual(['ent_sam', 'ent_sleep']);
    expect(loaded.edges.map((e) => e.id)).toEqual(['edg_health']);
    expect(loaded.hyperedges.map((h) => h.id)).toEqual(['hyp_health']);
    expect(loaded.predictions.map((p) => p.id)).toEqual(['prd_health']);
  });
});

describe('Compiled ontology_snapshots/ego_v2 single-doc call-start loader', () => {
  it('compiles bounded <= 100 KB snapshot, persists via 1-doc Firestore adapter, and loads in 1 read', async () => {
    const fake = fakeFirestore();
    fake.docs.set(`bogle_users/${TEST_UID}`, { displayName: 'Sam Rivera' });
    const snapshotStore = firestoreEgoSnapshotStore(fake.db);

    const entities = [
      makeEntity('ent_sam', 'Sam Rivera', { importance: 0.95 }),
      makeEntity('ent_mia', 'Mia', { importance: 0.85 }),
      makeEntity('ent_biscuit', 'Biscuit', { type: 'artifact', importance: 0.8 }),
    ];
    const edges = [
      makeEdge('edg_1', 'ent_sam', 'ent_mia', 'friend_of', { views: ['entity'] }),
      makeEdge('edg_2', 'ent_sam', 'ent_biscuit', 'owns', { views: ['entity'] }),
    ];
    const hyperedges = [
      makeHyperedge(
        'hyp_vet',
        'vet_visit',
        'Biscuit annual vet visit',
        [
          { role: 'agent', entityId: asEntityId('ent_sam') },
          { role: 'beneficiary', entityId: asEntityId('ent_biscuit') },
        ],
        { cueTrigger: { kind: 'next_call', fireAt: null, firedAt: null, cancelledAt: null } }
      ),
    ];
    const predictions = [makePrediction('prd_vet', 'Ask how Biscuit did at the vet', ['ent_biscuit'])];
    const stores = makeInMemoryStores({ entities, edges, hyperedges, predictions });

    const compiled = await compileEgoSnapshot({ ...stores, snapshotStore }, TEST_UID, {
      forgetGeneration: 4,
      persist: true,
      now: new Date(T2_ISO),
      env: ON,
    });
    expect(compiled.ok).toBe(true);
    if (!compiled.ok) return;
    expect(compiled.persisted).toBe(true);
    expect(compiled.snapshot.id).toBe(EGO_SNAPSHOT_DOC_ID);
    expect(compiled.snapshot.byteSize).toBeLessThanOrEqual(EGO_SNAPSHOT_MAX_BYTES);
    expect(fake.docs.has(`bogle_users/${TEST_UID}/ontology_snapshots/ego_v2`)).toBe(true);

    const getSnapshotSpy = vi.fn(snapshotStore.getSnapshot);
    const loaded = await loadEgoGraph(
      { snapshotStore: { getSnapshot: getSnapshotSpy, saveSnapshot: snapshotStore.saveSnapshot } },
      TEST_UID,
      { seedEntityIds: [asEntityId('ent_sam')], asOf: T2_ISO, minForgetGeneration: 4 }
    );
    expect(loaded.source).toBe('snapshot');
    expect(getSnapshotSpy).toHaveBeenCalledTimes(1);
    expect(loaded.entities).toHaveLength(3);
    expect(loaded.edges).toHaveLength(2);
    expect(loaded.hyperedges).toHaveLength(1);
    expect(loaded.predictions).toHaveLength(1);

    const fallbackLoaded = await loadEgoGraph({ ...stores, snapshotStore }, TEST_UID, {
      seedEntityIds: [asEntityId('ent_sam')],
      asOf: T2_ISO,
      minForgetGeneration: 5,
    });
    expect(fallbackLoaded.source).toBe('live_2hop');

    const tight = await compileEgoSnapshot(stores, TEST_UID, { maxBytes: 2048, now: new Date(T2_ISO), env: ON });
    expect(tight.ok && tight.snapshot.byteSize <= 2048).toBe(true);
    expect(toEgoSnapshotV2('wrong_id', {})).toBeNull();
    expect(toEgoSnapshotV2(EGO_SNAPSHOT_DOC_ID, { unexpected: true })).toBeNull();

    fake.docs.set(`bogle_users/${TEST_UID}`, { erasing: true });
    expect(
      await compileEgoSnapshot({ ...stores, snapshotStore }, TEST_UID, {
        persist: true,
        now: new Date(T3_ISO),
        env: ON,
      })
    ).toEqual({ ok: false, reason: 'erased' });
  });
});
