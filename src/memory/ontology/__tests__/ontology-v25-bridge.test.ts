import { describe, expect, it } from 'vitest';
import {
  CORE_ENTITY_TYPES,
  BINARY_PREDICATES,
  computeOntologyTurnSignals,
  defaultViewsForPredicate,
  ingestExtractionToOntology,
  normalizeToCanonicalDomain,
  personaCanSeeDomain,
  toOntologyDomain,
  type OntologyEntity,
  type OntologyEdge,
  type OntologyHyperedge,
  type OntologyTopic,
  type OntologyEntityStore,
  type OntologyGraphStore,
  type EntityId,
  type EdgeId,
  type HyperedgeId,
  type TopicId,
} from '../index.js';
import { mapDynamicFact, dualWriteFacts } from '../../writer/facts-dual-write.js';

function createInMemoryStores(): {
  entityStore: OntologyEntityStore;
  graphStore: OntologyGraphStore;
  entities: Map<EntityId, OntologyEntity>;
  edges: Map<EdgeId, OntologyEdge>;
  topics: Map<TopicId, OntologyTopic>;
} {
  const entities = new Map<EntityId, OntologyEntity>();
  const edges = new Map<EdgeId, OntologyEdge>();
  const hyperedges = new Map<HyperedgeId, OntologyHyperedge>();
  const topics = new Map<TopicId, OntologyTopic>();

  const entityStore: OntologyEntityStore = {
    getById: async (_uid, id) => entities.get(id) ?? null,
    getByCanonicalKey: async (_uid, key) =>
      [...entities.values()].find((e) => e.canonicalKey === key) ?? null,
    listByUser: async () => [...entities.values()],
    runTransaction: async (fn) =>
      fn({
        getById: async (_uid, id) => entities.get(id) ?? null,
        getByCanonicalKey: async (_uid, key) =>
          [...entities.values()].find((e) => e.canonicalKey === key) ?? null,
        listMergedInto: async () => [],
        isAccountErased: async () => false,
        save: (_uid, entity) => void entities.set(entity.id, entity),
      }),
  };

  const graphStore: OntologyGraphStore = {
    getEdgeById: async (_uid, id) => edges.get(id) ?? null,
    listEdges: async () => [...edges.values()],
    listEdgesBySupportingClaim: async () => [],
    getHyperedgeById: async (_uid, id) => hyperedges.get(id) ?? null,
    listHyperedges: async () => [...hyperedges.values()],
    listHyperedgesByEvidenceClaim: async () => [],
    getTopicById: async (_uid, id) => topics.get(id) ?? null,
    getTopicBySlug: async (_uid, slug) => [...topics.values()].find((t) => t.slug === slug) ?? null,
    listTopics: async () => [...topics.values()],
    runTransaction: async (fn) =>
      fn({
        getEdgeById: async (_uid, id) => edges.get(id) ?? null,
        getHyperedgeById: async (_uid, id) => hyperedges.get(id) ?? null,
        getTopicById: async (_uid, id) => topics.get(id) ?? null,
        getTopicBySlug: async (_uid, slug) =>
          [...topics.values()].find((t) => t.slug === slug) ?? null,
        listEdgesBySupportingClaim: async () => [],
        listHyperedgesByEvidenceClaim: async () => [],
        isAccountErased: async () => false,
        saveEdge: (_uid, edge) => void edges.set(edge.id, edge),
        saveHyperedge: (_uid, h) => void hyperedges.set(h.id, h),
        saveTopic: (_uid, t) => void topics.set(t.id, t),
      }),
  };

  return { entityStore, graphStore, entities, edges, topics };
}

describe('Canonical Ontology v2.5 domains, entities, predicates & bridge', () => {
  it('unifies all subsystem domain aliases onto 12 canonical domains and 7 W1 ontology domains', () => {
    for (const alias of [
      'money',
      'finance',
      'finances',
      'financial',
      'financial_stability',
      'investment',
    ]) {
      expect(normalizeToCanonicalDomain(alias)).toBe('money_finance');
      expect(toOntologyDomain(alias)).toBe('money');
    }
    expect(normalizeToCanonicalDomain('ceo-coaching')).toBe('work_career');
    expect(normalizeToCanonicalDomain('sleep_hrv')).toBe('health_energy');
    expect(normalizeToCanonicalDomain('legal-admin')).toBe('admin_legal');
    expect(personaCanSeeDomain('joel-dickson', 'financial')).toBe(true);
    expect(personaCanSeeDomain('joel-dickson', 'family')).toBe(false);
    expect(personaCanSeeDomain('ferni', 'legal-admin')).toBe(true);
  });

  it('includes all 19 core entity types and 40 binary predicates with MAGMA+BDI view routing', () => {
    expect(CORE_ENTITY_TYPES).toContain('pet');
    expect(CORE_ENTITY_TYPES).toContain('project');
    expect(CORE_ENTITY_TYPES).toContain('decision');
    expect(CORE_ENTITY_TYPES).toContain('stressor_trigger');
    expect(BINARY_PREDICATES).toHaveLength(40);
    expect(defaultViewsForPredicate('contradicts_claim')).toContain('semantic');
    expect(defaultViewsForPredicate('accountable_to')).toContain('volitional');
  });

  it('ingests deep extraction & live tool actions into ontology stores when ONTOLOGY_CORE=on', async () => {
    const { entityStore, graphStore, entities, edges, topics } = createInMemoryStores();
    const envOn = { ONTOLOGY_CORE: 'on' };

    const off = await ingestExtractionToOntology(
      entityStore,
      graphStore,
      'member-1',
      {
        sessionId: 'sess-1',
        entities: [{ name: 'Biscuit', type: 'pet' }],
        relationships: [{ source: 'User', target: 'Biscuit', type: 'cares_for' }],
      },
      {}
    );
    expect(off).toEqual({ entitiesUpserted: 0, edgesUpserted: 0, topicsUpserted: 0 });

    const on = await ingestExtractionToOntology(
      entityStore,
      graphStore,
      'member-1',
      {
        sessionId: 'sess-1',
        entities: [
          { name: 'Sarah Chen', type: 'person' },
          { name: 'Q3 Launch', type: 'project' },
          { name: 'Late meetings', type: 'stressor_trigger' },
          { name: 'Family presence', type: 'value' },
        ],
        relationships: [
          { source: 'User', target: 'Sarah Chen', type: 'colleague_of', strength: 0.85 },
          {
            source: 'Late meetings',
            target: 'Family presence',
            type: 'conflicts_with',
            strength: 0.9,
          },
          { source: 'Late meetings', target: 'Q3 Launch', type: 'causes', strength: 0.8 },
        ],
        categories: ['work'],
      },
      envOn
    );
    expect(on.entitiesUpserted).toBe(4);
    expect(on.edgesUpserted).toBe(3);
    expect(on.topicsUpserted).toBe(1);

    const signals = computeOntologyTurnSignals(
      { entities: [...entities.values()], edges: [...edges.values()], hyperedges: [] },
      'These late meetings are wrecking my evenings',
      'ferni'
    );
    expect(signals.causalChains.length).toBeGreaterThanOrEqual(1);
    expect(signals.bdiDrifts.length).toBeGreaterThanOrEqual(1);
    expect(topics.size).toBe(1);
  });

  it('propagates ONTOLOGY_CLAIM_V2 and maps V2 attributes in facts-dual-write', async () => {
    const mapped = mapDynamicFact(
      {
        entityName: 'User',
        factType: 'state',
        key: 'commitment',
        value: 'Ship v2 by Friday',
        confidence: 0.9,
      },
      'sess-2',
      'f-1'
    );
    expect(mapped.op).toBe('add');
    if (mapped.op !== 'noop') {
      expect(mapped.proposal.attribute).toBe('commitment');
    }

    let seenEnv: Record<string, string | undefined> | undefined;
    await dualWriteFacts('member-1', 'dynamic_facts', () => [mapped], {
      getDb: () => ({}) as never,
      env: { FACTS_DUAL_WRITE: 'on', MEMORY_FACTS: 'on', ONTOLOGY_CLAIM_V2: 'on' },
      propose: async (_db, _uid, _proposal, env) => {
        seenEnv = env;
        return { ok: true, op: 'add', id: 'f-1' } as never;
      },
    });
    expect(seenEnv?.ONTOLOGY_CLAIM_V2).toBe('on');
    expect(seenEnv?.MEMORY_FACTS).toBe('on');
  });
});
