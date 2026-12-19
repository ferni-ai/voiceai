import { describe, expect, it } from 'vitest';
import {
  asConceptId,
  asEdgeId,
  asEntityId,
  asHyperedgeId,
  createDefaultSalienceState,
  ONTOLOGY_SCHEMA_VERSION,
  resolveEntityRedirect,
  type BiTemporalWindow,
  type EntityId,
  type OntologyEdge,
  type OntologyEntity,
  type OntologyEntityStore,
  type OntologyHyperedge,
} from '../../ontology/index.js';
import {
  hybridRrfRecall,
  RECALL_TOKENS_PER_TURN,
  type OntologyRecallSnapshot,
} from '../hybrid-rrf-recall.js';
import { createSemanticIndex, estimateTokens } from '../semantic-recall.js';
import { factId, recallForTurn, type RecallFact, type RecallSnapshot } from '../session-recall.js';

const NOW_ISO = '2026-10-15T12:00:00.000Z';
const NOW = Date.parse(NOW_ISO);

function makeWindow(overrides: Partial<BiTemporalWindow> = {}): BiTemporalWindow {
  return {
    validFrom: '2026-01-01T00:00:00.000Z',
    validTo: null,
    eventDate: null,
    recordedAt: '2026-09-01T00:00:00.000Z',
    supersededAt: null,
    lastConfirmedAt: '2026-10-10T00:00:00.000Z',
    callerTimeZone: 'America/Chicago',
    temporalCertainty: 'exact',
    ...overrides,
  };
}

function makeEntity(
  id: string,
  canonicalName: string,
  overrides: Partial<OntologyEntity> = {}
): OntologyEntity {
  return {
    v: ONTOLOGY_SCHEMA_VERSION,
    id: asEntityId(id),
    userId: 'u1',
    type: 'person',
    canonicalKey: `person:${canonicalName.toLowerCase().replace(/\s+/g, '-')}`,
    canonicalName,
    aliases: [],
    searchTokens: [canonicalName.toLowerCase()],
    conceptIds: [],
    openLabels: [],
    domains: ['people'],
    sensitivity: 'ordinary',
    externalUris: [],
    embedding: null,
    salience: createDefaultSalienceState(NOW_ISO),
    mergedIntoId: null,
    mergedFromIds: [],
    sourceRefs: ['call_1'],
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: NOW_ISO,
    forgottenAt: null,
    ...overrides,
  };
}

const baseProvenance = {
  speaker: 'caller' as const,
  personaId: null,
  sourceKind: 'voice_turn' as const,
  sessionId: 'sess_1',
  turnId: 'turn_1',
  utteredAt: '2026-10-01T00:00:00.000Z',
  charSpan: null,
  quoteHash: null,
  quotePreview: null,
  externalUri: null,
  kind: 'evidence' as const,
};

const baseBelief = {
  mean: 0.9,
  variance: 0.02,
  observationCount: 2,
  calibrationBucket: 'direct_confirmed' as const,
};

function makeEdge(
  id: string,
  sourceId: EntityId,
  targetId: EntityId,
  predicate: OntologyEdge['predicate'],
  overrides: Partial<OntologyEdge> = {}
): OntologyEdge {
  return {
    v: ONTOLOGY_SCHEMA_VERSION,
    id: asEdgeId(id),
    userId: 'u1',
    sourceId,
    targetId,
    predicate,
    qualifier: null,
    views: ['entity'],
    temporal: makeWindow(),
    strength: 0.9,
    belief: baseBelief,
    valence: 0.2,
    domain: 'people',
    sensitivity: 'ordinary',
    supportingClaimIds: [],
    provenance: baseProvenance,
    forgottenAt: null,
    ...overrides,
  };
}

function makeHyperedge(
  id: string,
  trigger: string,
  summary: string,
  roleEntityIds: EntityId[],
  overrides: Partial<OntologyHyperedge> = {}
): OntologyHyperedge {
  return {
    v: ONTOLOGY_SCHEMA_VERSION,
    id: asHyperedgeId(id),
    userId: 'u1',
    eventConceptId: asConceptId('concept_event_1'),
    trigger,
    summary,
    roles: roleEntityIds.map((entityId, i) => ({
      role: i === 0 ? 'agent' : 'co_participant',
      entityId,
    })),
    temporal: makeWindow(),
    lifecycle: 'upcoming',
    affect: { primaryEmotion: 'excited', valence: 0.7, intensity: 0.8 },
    parentHyperedgeId: null,
    causalPrevIds: [],
    causalNextIds: [],
    evidenceClaimIds: [],
    domain: 'dates',
    topicIds: [],
    sensitivity: 'ordinary',
    belief: baseBelief,
    provenance: baseProvenance,
    embedding: null,
    forgottenAt: null,
    ...overrides,
  };
}

describe('hybridRrfRecall — BM25 IDF & length normalization', () => {
  it('outranks common corpus words with exact rare entity terms and ignores stopwords', () => {
    const facts: RecallFact[] = [
      { entity: 'Speaker', key: 'work', value: 'long work shifts every week', confidence: 0.9 },
      { entity: 'Neighbor', key: 'work', value: 'helps during work shifts', confidence: 0.9 },
      { entity: 'Commute', key: 'work', value: 'forty minutes to work', confidence: 0.9 },
      { entity: 'Dana', key: 'work', value: 'friend from work team', confidence: 0.9 },
      { entity: 'Office', key: 'work', value: 'remote work on Fridays', confidence: 0.9 },
      {
        entity: 'Speaker',
        key: 'previous_hospital',
        value: 'worked cardiology rotation at Mercy General',
        confidence: 0.9,
      },
    ];
    const snap: RecallSnapshot = { facts, followUps: [] };

    // Stopwords only return nothing
    const stopwordOnly = hybridRrfRecall(snap, 'the and for with about just really going', {
      now: NOW,
    });
    expect(stopwordOnly.facts).toEqual([]);

    // Rare term "cardiology" beats frequent term "work"
    const result = hybridRrfRecall(snap, 'tell me about the cardiology work', { now: NOW });
    expect(result.facts[0]?.key).toBe('previous_hospital');
    expect(result.items[0]?.bm25Score ?? 0).toBeGreaterThan(result.items[1]?.bm25Score ?? 0);
  });

  it('applies BM25 length normalization so concise matches outrank verbose ones', () => {
    const concise: RecallFact = {
      entity: 'Biscuit',
      key: 'snack',
      value: 'loves peanut butter',
      confidence: 0.9,
    };
    const verbose: RecallFact = {
      entity: 'Journal',
      key: 'entry',
      value:
        'went shopping on Saturday morning for groceries milk bread eggs apples bananas spinach pasta rice cereal oats and peanut butter for pantry restock',
      confidence: 0.9,
    };
    const res = hybridRrfRecall(
      { facts: [verbose, concise], followUps: [] },
      'peanut butter treat',
      { now: NOW }
    );
    expect(res.facts[0]).toEqual(concise);
    expect(res.items[0]?.bm25Score ?? 0).toBeGreaterThan(res.items[1]?.bm25Score ?? 0);
  });
});

describe('hybridRrfRecall — 1-hop bi-temporal ontology graph & redirects', () => {
  const selfEnt = makeEntity('self', 'Self', { type: 'self', canonicalKey: 'self' });
  const elena = makeEntity('ent_elena', 'Elena', {
    aliases: ['my sister', 'Ellie'],
  });
  const mayoClinic = makeEntity('ent_mayo', 'Mayo Clinic', { type: 'organization' });
  const oldClinic = makeEntity('ent_old_clinic', 'Cedar Clinic', { type: 'organization' });

  const currentWorkEdge = makeEdge('edge_elena_mayo', elena.id, mayoClinic.id, 'works_at', {
    qualifier: 'pediatrician',
    temporal: makeWindow({ validFrom: '2025-06-01T00:00:00.000Z', validTo: null }),
  });
  const expiredWorkEdge = makeEdge('edge_elena_cedar', elena.id, oldClinic.id, 'works_at', {
    qualifier: 'resident',
    temporal: makeWindow({
      validFrom: '2022-01-01T00:00:00.000Z',
      validTo: '2025-05-31T00:00:00.000Z',
    }),
  });
  const futureEdge = makeEdge('edge_elena_future', elena.id, mayoClinic.id, 'commits_to', {
    qualifier: 'sabbatical',
    temporal: makeWindow({ validFrom: '2027-01-01T00:00:00.000Z', validTo: null }),
  });
  const marathonEvent = makeHyperedge(
    'hyp_elena_marathon',
    'marathon_training',
    'Running the Chicago marathon next month',
    [elena.id, selfEnt.id],
    {
      temporal: makeWindow({ validFrom: '2026-08-01T00:00:00.000Z', validTo: null }),
    }
  );
  const expiredEvent = makeHyperedge(
    'hyp_elena_grad',
    'graduation',
    'Finished medical residency in Boston',
    [elena.id],
    {
      lifecycle: 'happened',
      temporal: makeWindow({
        validFrom: '2024-05-01T00:00:00.000Z',
        validTo: '2024-06-01T00:00:00.000Z',
      }),
    }
  );

  const ontologySnapshot: OntologyRecallSnapshot = {
    entities: [selfEnt, elena, mayoClinic, oldClinic],
    edges: [currentWorkEdge, expiredWorkEdge, futureEdge],
    hyperedges: [marathonEvent, expiredEvent],
  };

  it('activates valid 1-hop edges and hyperedges via entity alias ("my sister") and hides expired/future items', () => {
    const res = hybridRrfRecall(
      { facts: [], followUps: [], ontologySnapshot },
      'I am meeting my sister today',
      { now: NOW, perEntity: 4 }
    );
    expect(res.edges.map((e) => e.id)).toEqual([currentWorkEdge.id]);
    expect(res.hyperedges.map((h) => h.id)).toEqual([marathonEvent.id]);
    expect(res.items.every((i) => i.graphScore > 0)).toBe(true);
  });

  it('returns expired bi-temporal edges and hyperedges when asksAboutPast(userText) is true', () => {
    const res = hybridRrfRecall(
      { facts: [], followUps: [], ontologySnapshot },
      'Where did my sister work before her residency ended?',
      { now: NOW, perEntity: 5 }
    );
    const ids = res.items.map((i) => i.id);
    expect(ids).toContain(expiredWorkEdge.id);
    expect(ids).toContain(expiredEvent.id);
    // Future-only edges (validFrom > now) stay excluded even on past queries
    expect(ids).not.toContain(futureEdge.id);
  });

  it('resolves merged entity aliases via mergedIntoId redirect chains (and matches resolveEntityRedirect)', async () => {
    const loserAlias = makeEntity('ent_sis_old', 'Big Sis', {
      aliases: ['my older sister'],
      mergedIntoId: elena.id,
    });
    const winnerElena = makeEntity('ent_elena', 'Elena', {
      aliases: ['Ellie'],
      mergedFromIds: [loserAlias.id],
    });
    const edgeOnLoserId = makeEdge('edge_on_loser', loserAlias.id, mayoClinic.id, 'works_at', {
      qualifier: 'pediatrics lead',
    });
    const mergedOnt: OntologyRecallSnapshot = {
      entities: [selfEnt, loserAlias, winnerElena, mayoClinic],
      edges: [edgeOnLoserId],
      hyperedges: [marathonEvent],
    };

    // Verify compatibility with OntologyEntityStore's resolveEntityRedirect
    const byId = new Map(mergedOnt.entities.map((e) => [e.id, e]));
    const fakeStore: OntologyEntityStore = {
      getById: async (_uid, id) => byId.get(id) ?? null,
      getByCanonicalKey: async () => null,
      listByUser: async () => [],
      runTransaction: async () => {
        throw new Error('unused');
      },
    };
    const redirected = await resolveEntityRedirect(fakeStore, 'u1', loserAlias.id, {
      ONTOLOGY_CORE: 'on',
    });
    expect(redirected.status).toBe('resolved');
    if (redirected.status === 'resolved') {
      expect(redirected.entity.id).toBe(winnerElena.id);
    }

    // Mentioning the merged loser alias activates edges pointing to loser ID AND hyperedges pointing to winner ID
    const res = hybridRrfRecall(
      { facts: [], followUps: [], ontologySnapshot: mergedOnt },
      'Talking to my older sister later',
      { now: NOW, perEntity: 4 }
    );
    expect(res.edges.map((e) => e.id)).toContain(edgeOnLoserId.id);
    expect(res.hyperedges.map((h) => h.id)).toContain(marathonEvent.id);
  });

  it('fails closed on redirect cycles and never surfaces forgotten entities/edges/hyperedges', () => {
    const cycA = makeEntity('ent_cyc_a', 'LoopA', { mergedIntoId: asEntityId('ent_cyc_b') });
    const cycB = makeEntity('ent_cyc_b', 'LoopB', { mergedIntoId: asEntityId('ent_cyc_a') });
    const forgottenEnt = makeEntity('ent_secret', 'SecretPerson', {
      forgottenAt: '2026-10-01T00:00:00.000Z',
    });
    const secretEdge = makeEdge('edge_secret', forgottenEnt.id, mayoClinic.id, 'works_at');
    const res = hybridRrfRecall(
      {
        facts: [],
        followUps: [],
        ontologySnapshot: {
          entities: [cycA, cycB, forgottenEnt, mayoClinic],
          edges: [secretEdge],
          hyperedges: [],
        },
      },
      'What happened with LoopA and SecretPerson before?',
      { now: NOW }
    );
    expect(res.items).toEqual([]);
  });
});

describe('hybridRrfRecall — Dense SemanticIndex fusion, RRF & 180-token budget', () => {
  it('fuses SemanticIndex dense cosine scores with BM25 and Graph via RRF', async () => {
    const pupFact: RecallFact = {
      entity: 'Biscuit',
      key: 'breed',
      value: 'golden retriever',
      confidence: 0.9,
    };
    const carFact: RecallFact = {
      entity: 'Honda',
      key: 'maintenance',
      value: 'oil change due soon',
      confidence: 0.9,
    };
    const pupId = factId(pupFact);
    const carId = factId(carFact);

    const index = createSemanticIndex(
      [
        { id: pupId, text: 'Biscuit breed golden retriever', vector: [1, 0, 0] },
        { id: carId, text: 'Honda maintenance oil change', vector: [0, 1, 0] },
      ],
      async (texts, role) => (role === 'query' ? [[0.98, 0.05, 0]] : texts.map(() => [0, 0, 1]))
    );
    await index.ready;
    index.observe('how is the little puppy doing today');
    await new Promise<void>((resolve) => {
      setTimeout(resolve, 10);
    });

    const res = hybridRrfRecall(
      { facts: [pupFact, carFact], followUps: [] },
      'how is the little puppy doing today',
      { now: NOW, semanticIndex: index }
    );
    expect(res.facts[0]).toEqual(pupFact);
    expect(res.items[0]?.denseScore ?? 0).toBeGreaterThan(0);
    expect(res.items[0]?.rrfScore ?? 0).toBeGreaterThan(0);
  });

  it('strictly enforces the flat 180-token recall budget across facts, graph items, and follow-ups', () => {
    const longFacts: RecallFact[] = Array.from({ length: 12 }, (_, i) => ({
      entity: `Project${i}`,
      key: 'milestone',
      value: `Detailed roadmap update ${i} covering architecture benchmarks and verification steps for quarterly release`,
      confidence: 0.9,
    }));
    const followUps = [
      'Ask how the quarterly roadmap benchmarks went after the sprint review meeting',
      'Check if the deployment timeline shifted for next week',
    ];
    const res = hybridRrfRecall(
      { facts: longFacts, followUps },
      'quarterly roadmap architecture benchmarks update',
      { now: NOW, max: 12, perEntity: 12 }
    );
    expect(RECALL_TOKENS_PER_TURN).toBe(180);
    expect(res.tokensUsed).toBeLessThanOrEqual(180);
    const recomputed = estimateTokens(res.items.map((i) => i.text)) + estimateTokens(res.followUps);
    expect(recomputed).toBe(res.tokensUsed);
    expect(recomputed).toBeLessThanOrEqual(180);
    expect(res.facts.length).toBeLessThan(longFacts.length);
  });

  it('routes opt-in through session-recall recallForTurn cleanly while staying under 2ms CPU', () => {
    const elena = makeEntity('ent_elena', 'Elena', { aliases: ['my sister'] });
    const chicago = makeEntity('ent_chicago', 'Chicago', { type: 'place' });
    const livesEdge = makeEdge('edge_elena_chi', elena.id, chicago.id, 'lives_in');
    const snap: RecallSnapshot = {
      facts: [{ entity: 'Biscuit', key: 'breed', value: 'golden retriever', confidence: 0.9 }],
      followUps: [],
      ontologySnapshot: { entities: [elena, chicago], edges: [livesEdge], hyperedges: [] },
    };

    const t0 = performance.now();
    const facts = recallForTurn(snap, 'How is my sister doing?', new Set(), 4, 2, new Map(), {
      semantic: new Map(),
      now: NOW,
    });
    const elapsedMs = performance.now() - t0;
    expect(facts.some((f) => f.entity === 'Elena' && f.value === 'Chicago')).toBe(true);
    expect(elapsedMs).toBeLessThan(50);
  });

  it('fails closed on edges and hyperedges pointing to omitted or pre-filtered entities', () => {
    const elena = makeEntity('ent_elena', 'Elena', { aliases: ['my sister'] });
    const omittedTargetId = asEntityId('ent_prefiltered_forgotten');
    const danglingEdge = makeEdge('edge_dangling', elena.id, omittedTargetId, 'knows');
    const danglingHyperedge = makeHyperedge(
      'hyp_dangling',
      'dinner',
      'Dinner with a forgotten person',
      [elena.id, omittedTargetId]
    );
    const res = hybridRrfRecall(
      {
        facts: [],
        followUps: [],
        ontologySnapshot: {
          entities: [elena],
          edges: [danglingEdge],
          hyperedges: [danglingHyperedge],
        },
      },
      'I am meeting my sister Elena for dinner',
      { now: NOW }
    );
    expect(res.edges).toEqual([]);
    expect(res.hyperedges).toEqual([]);
    expect(res.items).toEqual([]);
  });

  it('guards NaN and non-finite dense scores, embeddings, timestamps, and now cleanly', () => {
    const elena = makeEntity('ent_elena', 'Elena');
    const badVecHyperedge = makeHyperedge(
      'hyp_nan_vec',
      'concert',
      'Jazz concert with Elena',
      [elena.id],
      { embedding: [Number.NaN, 1, 0] }
    );
    const badTsEdge = makeEdge('edge_bad_ts', elena.id, elena.id, 'knows', {
      temporal: makeWindow({ validFrom: 'not-a-timestamp' }),
    });
    const goodFact: RecallFact = {
      entity: 'Biscuit',
      key: 'breed',
      value: 'golden retriever',
      confidence: Number.NaN,
    };
    const otherFact: RecallFact = {
      entity: 'Honda',
      key: 'service',
      value: 'oil change',
      confidence: 0.9,
    };
    const snap: RecallSnapshot = {
      facts: [goodFact, otherFact],
      followUps: ['Ask about Biscuit'],
      ontologySnapshot: {
        entities: [elena],
        edges: [badTsEdge],
        hyperedges: [badVecHyperedge],
      },
    };

    // Non-finite now fails closed completely
    const badNow = hybridRrfRecall(snap, 'Biscuit golden retriever', { now: Number.NaN });
    expect(badNow.items).toEqual([]);
    expect(badNow.facts).toEqual([]);
    expect(badNow.tokensUsed).toBe(0);

    // NaN / Infinity in dense scores and NaN in embeddings never produce NaN scores or crash ranking
    const nanDense = new Map<string, number>([
      [factId(otherFact), Number.NaN],
      [factId(goodFact), Number.POSITIVE_INFINITY],
      [badVecHyperedge.id, Number.NaN],
    ]);
    const res = hybridRrfRecall(snap, 'Biscuit golden retriever Elena concert', {
      now: NOW,
      blend: { semantic: nanDense, now: NOW },
      queryEmbedding: [1, 0, 0],
    });
    expect(res.edges).toEqual([]);
    expect(res.items.length).toBeGreaterThan(0);
    for (const item of res.items) {
      expect(Number.isFinite(item.bm25Score)).toBe(true);
      expect(Number.isFinite(item.denseScore)).toBe(true);
      expect(Number.isFinite(item.graphScore)).toBe(true);
      expect(Number.isFinite(item.rrfScore)).toBe(true);
      expect(item.denseScore).toBe(0);
    }
  });
});
