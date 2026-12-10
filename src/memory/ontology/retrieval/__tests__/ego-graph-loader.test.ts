/**
 * Tests for bounded 2-hop ego-graph loading, bi-temporal `asOf` filtering,
 * forgotten/retracted/low-confidence exclusion, and optional Wave-3 `visibilityFilter`
 * (including direct `isEntityVisible` exclusion on general-domain edges and seeds).
 *
 * Fictional fixtures only (Sam Rivera, Mia, Biscuit, 555-0142, example.com).
 */

import { describe, expect, it, vi } from 'vitest';
import {
  asEntityId,
  loadEgoGraph,
  type OntologyEntityStore,
  type OntologyGraphStore,
  type OntologyPredictionStore,
} from '../../index.js';
import {
  T0_ISO,
  T1_ISO,
  T2_ISO,
  TEST_UID,
  makeEdge,
  makeEntity,
  makeHyperedge,
  makePrediction,
} from './retrieval-test-fixtures.js';

function makeInMemoryStores(seed: {
  entities?: Array<ReturnType<typeof makeEntity>>;
  edges?: Array<ReturnType<typeof makeEdge>>;
  hyperedges?: Array<ReturnType<typeof makeHyperedge>>;
  predictions?: Array<ReturnType<typeof makePrediction>>;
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

  it('enforces isEntityVisible directly even when a denied-domain entity is linked via a general edge or seeded directly', async () => {
    const entities = [
      makeEntity('ent_sam', 'Sam Rivera', { domains: ['general'], importance: 0.9 }),
      makeEntity('ent_budget', 'Emergency Fund', {
        type: 'goal',
        domains: ['money'],
        importance: 0.95,
      }),
      makeEntity('ent_sleep', 'Sleep Routine', {
        type: 'habit_pattern',
        domains: ['health'],
        importance: 0.7,
      }),
    ];
    // General-domain edge connects Sam -> Emergency Fund (money-domain entity)
    const edges = [
      makeEdge('edg_general_link', 'ent_sam', 'ent_budget', 'commits_to', {
        domain: 'general',
      }),
      makeEdge('edg_health', 'ent_sam', 'ent_sleep', 'advances', { domain: 'health' }),
    ];
    const stores = makeInMemoryStores({ entities, edges });
    const denyMoney = (item: { domain: string }) => item.domain !== 'money';

    // Directly seeded with ent_budget AND reachable via general-domain edge -> ent_budget MUST be excluded
    const directSeeded = await loadEgoGraph(stores, TEST_UID, {
      seedEntityIds: [asEntityId('ent_sam'), asEntityId('ent_budget')],
      asOf: T2_ISO,
      visibilityFilter: denyMoney,
    });
    expect(directSeeded.entities.map((e) => e.id)).toEqual(['ent_sam', 'ent_sleep']);
    expect(directSeeded.edges.map((e) => e.id)).toEqual(['edg_health']);

    // Empty seedEntityIds fallback (top-salience entity is ent_budget at 0.95) -> MUST still exclude ent_budget
    const unseeded = await loadEgoGraph(stores, TEST_UID, {
      seedEntityIds: [],
      asOf: T2_ISO,
      visibilityFilter: denyMoney,
    });
    expect(unseeded.entities.map((e) => e.id)).not.toContain(asEntityId('ent_budget'));
    expect(unseeded.entities.map((e) => e.id)).toContain(asEntityId('ent_sam'));
  });
});
