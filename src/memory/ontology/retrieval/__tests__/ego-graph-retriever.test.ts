/**
 * Integration tests for PR 4.1 orchestrator (`retrieveWithEgoGraph`), RRF fusion,
 * timeout/error fallback, `EGO_GRAPH_RETRIEVAL=off` zero-read/zero-write no-op,
 * and module-load logger spy privacy verification.
 *
 * Module-level logger spy snapshot is captured at module load time BEFORE Vitest
 * clearMocks runs, proving BOTH non-vacuous spy hits AND zero PII leaks.
 *
 * Fictional fixtures only (Sam Rivera, Mia, Biscuit, 555-0142, example.com).
 */

import { describe, expect, it, vi } from 'vitest';
import { fakeFirestore } from '../../../../services/stores/__tests__/fake-firestore.js';

interface LoggerSpy {
  readonly module: string;
  readonly debug: ReturnType<typeof vi.fn>;
  readonly info: ReturnType<typeof vi.fn>;
  readonly warn: ReturnType<typeof vi.fn>;
  readonly error: ReturnType<typeof vi.fn>;
}

const capturedLoggers = vi.hoisted(() => {
  const instances: LoggerSpy[] = [];
  const createLoggerSpy = vi.fn((opts?: { module?: string } | string) => {
    const mod = typeof opts === 'string' ? opts : (opts?.module ?? 'unknown');
    const inst: LoggerSpy = {
      module: mod,
      debug: vi.fn(),
      info: vi.fn(),
      warn: vi.fn(),
      error: vi.fn(),
    };
    instances.push(inst);
    return inst;
  });
  return { instances, createLoggerSpy };
});

vi.mock('../../../../utils/safe-logger.js', () => ({
  createLogger: capturedLoggers.createLoggerSpy,
}));

import {
  asEntityId,
  compileEgoSnapshot,
  firestoreEgoSnapshotStore,
  fuseMultiViewRrf,
  retrieveWithEgoGraph,
  type EgoSnapshotStore,
  type OntologyEntityStore,
  type OntologyGraphStore,
  type OntologyPredictionStore,
} from '../../index.js';
import {
  makeEdge,
  makeEntity,
  makeHyperedge,
  makePrediction,
  T2_ISO,
  TEST_UID,
} from './retrieval-test-fixtures.js';

// Snapshot captured at module load BEFORE Vitest clearMocks clears createLoggerSpy calls.
const MODULE_LOAD_LOGGER_SNAPSHOT = {
  createLoggerCallCount: capturedLoggers.createLoggerSpy.mock.calls.length,
  registeredModules: capturedLoggers.instances.map((l) => l.module),
  instances: [...capturedLoggers.instances],
};

const ON = { EGO_GRAPH_RETRIEVAL: 'on' };
const OFF = { EGO_GRAPH_RETRIEVAL: 'off' };

describe('EGO_GRAPH_RETRIEVAL=off strict zero-read/zero-write no-op', () => {
  it('performs zero store reads or writes across retriever and compiler when off', async () => {
    const entityStore: OntologyEntityStore = {
      getById: vi.fn(), getByCanonicalKey: vi.fn(), listByUser: vi.fn(), runTransaction: vi.fn(),
    };
    const graphStore: OntologyGraphStore = {
      getEdgeById: vi.fn(), listEdges: vi.fn(), listEdgesBySupportingClaim: vi.fn(),
      getHyperedgeById: vi.fn(), listHyperedges: vi.fn(), listHyperedgesByEvidenceClaim: vi.fn(),
      getTopicById: vi.fn(), getTopicBySlug: vi.fn(), listTopics: vi.fn(), runTransaction: vi.fn(),
    };
    const predictionStore: OntologyPredictionStore = {
      getById: vi.fn(), listByUser: vi.fn(), listByEvidenceClaim: vi.fn(), runTransaction: vi.fn(),
    };
    const snapshotStore: EgoSnapshotStore = { getSnapshot: vi.fn(), saveSnapshot: vi.fn() };

    const res = await retrieveWithEgoGraph(
      { entityStore, graphStore, predictionStore, snapshotStore },
      {
        userId: TEST_UID,
        query: 'Why did Sam miss Tuesday?',
        denseCandidates: [{ id: 'clm_base_1', score: 0.9, label: 'Base dense' }],
        env: OFF,
      }
    );
    expect(res.enabled).toBe(false);
    expect(res.fallbackUsed).toBe(false);
    expect(res.results.map((r) => r.id)).toEqual(['clm_base_1']);

    const compiled = await compileEgoSnapshot(
      { entityStore, graphStore, predictionStore, snapshotStore },
      TEST_UID,
      { persist: true, env: OFF }
    );
    expect(compiled).toEqual({ ok: false, reason: 'disabled' });

    for (const fn of [
      ...Object.values(entityStore),
      ...Object.values(graphStore),
      ...Object.values(predictionStore),
      ...Object.values(snapshotStore),
    ]) {
      expect(fn).not.toHaveBeenCalled();
    }
  });
});

describe('RRF fusion, graceful timeout/error fallback, and zero-PII telemetry', () => {
  it('fuses multi-view PPR + Vertex dense + BM25 lexical candidates preserving provenance & view breakdown', async () => {
    const fake = fakeFirestore();
    fake.docs.set(`bogle_users/${TEST_UID}`, { displayName: 'Sam Rivera' });
    const snapshotStore = firestoreEgoSnapshotStore(fake.db);

    const entities = [
      makeEntity('ent_sam', 'SENTINEL_NAME_SAM_RIVERA'),
      makeEntity('ent_mia', 'SENTINEL_NAME_MIA_555_0142'),
      makeEntity('ent_biscuit', 'SENTINEL_NAME_BISCUIT_EXAMPLE_COM', { type: 'artifact' }),
    ];
    const edges = [
      makeEdge('edg_sm', 'ent_sam', 'ent_mia', 'friend_of', {
        views: ['entity', 'causal'],
        claimIds: ['clm_ppr_mia'],
      }),
      makeEdge('edg_sb', 'ent_sam', 'ent_biscuit', 'owns', {
        views: ['entity'],
        claimIds: ['clm_ppr_biscuit'],
      }),
    ];
    const hyperedges = [
      makeHyperedge(
        'hyp_walk',
        'park_walk',
        'SENTINEL_SUMMARY_WALK_BISCUIT',
        [{ role: 'agent', entityId: asEntityId('ent_sam') }],
        { cueTrigger: { kind: 'next_call', fireAt: null, firedAt: null, cancelledAt: null } }
      ),
    ];
    const predictions = [makePrediction('prd_check', 'SENTINEL_PRED_SUMMARY_SAM', ['ent_mia'])];

    const entityStore: OntologyEntityStore = {
      getById: vi.fn(async () => null), getByCanonicalKey: vi.fn(async () => null),
      listByUser: vi.fn(async () => entities), runTransaction: vi.fn(),
    };
    const graphStore: OntologyGraphStore = {
      getEdgeById: vi.fn(async () => null), listEdges: vi.fn(async () => edges),
      listEdgesBySupportingClaim: vi.fn(async () => []), getHyperedgeById: vi.fn(async () => null),
      listHyperedges: vi.fn(async () => hyperedges), listHyperedgesByEvidenceClaim: vi.fn(async () => []),
      getTopicById: vi.fn(async () => null), getTopicBySlug: vi.fn(async () => null),
      listTopics: vi.fn(async () => []), runTransaction: vi.fn(),
    };
    const predictionStore: OntologyPredictionStore = {
      getById: vi.fn(async () => null), listByUser: vi.fn(async () => predictions),
      listByEvidenceClaim: vi.fn(async () => []), runTransaction: vi.fn(),
    };

    const compiled = await compileEgoSnapshot(
      { entityStore, graphStore, predictionStore, snapshotStore },
      TEST_UID,
      { persist: true, now: new Date(T2_ISO), env: ON }
    );
    expect(compiled.ok).toBe(true);

    const res = await retrieveWithEgoGraph(
      { snapshotStore },
      {
        userId: TEST_UID,
        query: 'SENTINEL_QUERY_WHY_SAM_RIVERA_555_0142',
        seedEntityIds: [asEntityId('ent_sam')],
        asOf: T2_ISO,
        denseCandidates: [
          {
            id: 'ent_mia',
            score: 0.94,
            itemType: 'entity',
            label: 'SENTINEL_NAME_MIA_555_0142',
            provenanceIds: ['clm_dense_mia'],
          },
          { id: 'clm_only_dense', score: 0.8, provenanceIds: ['clm_only_dense'] },
        ],
        lexicalCandidates: [
          {
            id: 'ent_mia',
            score: 12.5,
            itemType: 'entity',
            label: 'SENTINEL_NAME_MIA_555_0142',
            provenanceIds: ['clm_bm25_mia'],
          },
        ],
        env: ON,
      }
    );

    expect(res.enabled).toBe(true);
    expect(res.fallbackUsed).toBe(false);
    expect(res.metrics.source).toBe('snapshot');
    expect(res.results[0].id).toBe('ent_mia');
    expect(res.results[0].sources).toEqual(['ego_ppr', 'dense_vertex', 'lexical_bm25']);
    expect(res.results[0].provenanceIds).toEqual(['clm_bm25_mia', 'clm_dense_mia', 'clm_ppr_mia']);
    expect(res.results[0].viewContributions).toBeDefined();

    // Timeout fallback test
    const slowStore: EgoSnapshotStore = {
      getSnapshot: () =>
        new Promise((resolve) => {
          setTimeout(() => resolve(null), 120);
        }),
      saveSnapshot: async () => true,
    };
    const timedOut = await retrieveWithEgoGraph(
      { snapshotStore: slowStore },
      {
        userId: TEST_UID,
        query: 'SENTINEL_QUERY_TIMEOUT',
        timeoutMs: 15,
        denseCandidates: [{ id: 'clm_fallback_dense', score: 0.9 }],
        lexicalCandidates: [{ id: 'clm_fallback_bm25', score: 5.0 }],
        env: ON,
      }
    );
    expect(timedOut.fallbackUsed).toBe(true);
    expect(timedOut.fallbackReason).toBe('timeout');
    expect(timedOut.results.map((r) => r.id)).toEqual(['clm_fallback_dense', 'clm_fallback_bm25']);

    // Error fallback test
    const brokenStore: EgoSnapshotStore = {
      getSnapshot: async () => {
        throw new Error('SENTINEL_ERR_SAM_RIVERA_EXAMPLE_COM');
      },
      saveSnapshot: async () => false,
    };
    const errored = await retrieveWithEgoGraph(
      { snapshotStore: brokenStore },
      {
        userId: TEST_UID,
        query: 'SENTINEL_QUERY_ERR',
        denseCandidates: [{ id: 'clm_safe', score: 0.7 }],
        env: ON,
      }
    );
    expect(errored.fallbackUsed).toBe(true);
    expect(errored.fallbackReason).toBe('error');
    expect(errored.results.map((r) => r.id)).toEqual(['clm_safe']);

    // Pure RRF consensus check
    const rrf = fuseMultiViewRrf(
      [],
      [{ id: 'a', score: 0.9 }, { id: 'b', score: 0.8 }],
      [{ id: 'b', score: 5.0 }]
    );
    expect(rrf[0].id).toBe('b');

    // Corrupt snapshot triggers warn log on snapshot store (non-vacuous)
    fake.docs.set(`bogle_users/${TEST_UID}/ontology_snapshots/ego_v2`, {
      badField: 'SENTINEL_CORRUPT_SNAPSHOT_EMAIL_EXAMPLE_COM',
    });
    expect(await snapshotStore.getSnapshot(TEST_UID)).toBeNull();

    expect(MODULE_LOAD_LOGGER_SNAPSHOT.createLoggerCallCount).toBeGreaterThanOrEqual(4);
    expect(MODULE_LOAD_LOGGER_SNAPSHOT.registeredModules).toEqual(
      expect.arrayContaining([
        'ontology-ego-retriever',
        'ontology-ego-compiler',
        'ontology-ego-snapshot-store',
        'ontology-speculative-prefetch',
      ])
    );
    const allLogCalls = MODULE_LOAD_LOGGER_SNAPSHOT.instances.flatMap((inst) => [
      ...inst.debug.mock.calls,
      ...inst.info.mock.calls,
      ...inst.warn.mock.calls,
      ...inst.error.mock.calls,
    ]);
    expect(allLogCalls.length).toBeGreaterThanOrEqual(4);
    const serialized = JSON.stringify(allLogCalls);
    const sentinels = [
      'SENTINEL_NAME_SAM_RIVERA', 'SENTINEL_NAME_MIA_555_0142', 'SENTINEL_NAME_BISCUIT_EXAMPLE_COM',
      'SENTINEL_SUMMARY_WALK_BISCUIT', 'SENTINEL_PRED_SUMMARY_SAM', 'SENTINEL_QUERY_WHY_SAM_RIVERA_555_0142',
      'SENTINEL_ERR_SAM_RIVERA_EXAMPLE_COM', 'SENTINEL_CORRUPT_SNAPSHOT_EMAIL_EXAMPLE_COM',
      'SENTINEL_QUOTE_SAM_RIVERA_555_0142',
    ];
    for (const sentinel of sentinels) expect(serialized).not.toContain(sentinel);
  });
});
