/**
 * Module-load logger privacy verification for ALL 4 PR 4.1 retrieval modules:
 * `ontology-ego-retriever`, `ontology-ego-compiler`, `ontology-ego-snapshot-store`,
 * and `ontology-speculative-prefetch`.
 *
 * Uses an opaque UID (`u-test-9001`) so caller names can never hide inside `uid`.
 * Asserts BOTH per-module non-vacuous spy hits (`>= 1` each) AND zero PII leaks
 * (both uppercase `SENTINEL_*` markers AND literal fictional PII strings).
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
  createSpeculativePrefetcher,
  firestoreEgoSnapshotStore,
  retrieveWithEgoGraph,
  type OntologyEntityStore,
  type OntologyGraphStore,
  type OntologyPredictionStore,
} from '../../index.js';
import {
  T2_ISO,
  makeEdge,
  makeEntity,
  makeHyperedge,
  makePrediction,
} from './retrieval-test-fixtures.js';

const MODULE_LOAD_LOGGER_SNAPSHOT = {
  createLoggerCallCount: capturedLoggers.createLoggerSpy.mock.calls.length,
  instances: [...capturedLoggers.instances],
};

const OPAQUE_UID = 'u-test-9001';
const ON = { EGO_GRAPH_RETRIEVAL: 'on' };

function callsForModule(mod: string): unknown[][] {
  return MODULE_LOAD_LOGGER_SNAPSHOT.instances
    .filter((i) => i.module === mod)
    .flatMap((inst) => [
      ...inst.debug.mock.calls,
      ...inst.info.mock.calls,
      ...inst.warn.mock.calls,
      ...inst.error.mock.calls,
    ]);
}

describe('Zero-PII structured telemetry across all 4 PR 4.1 retrieval modules', () => {
  it('records >= 1 log call per module and leaks zero sentinels or literal fixture PII', async () => {
    const fake = fakeFirestore();
    fake.docs.set(`bogle_users/${OPAQUE_UID}`, { displayName: 'Sam Rivera' });
    const snapshotStore = firestoreEgoSnapshotStore(fake.db);

    const entities = [
      makeEntity('ent_sam', 'Sam Rivera SENTINEL_NAME_SAM_RIVERA'),
      makeEntity('ent_mia', 'Mia 555-0142 SENTINEL_NAME_MIA_555_0142'),
      makeEntity('ent_biscuit', 'Biscuit example.com SENTINEL_NAME_BISCUIT_EXAMPLE_COM', {
        type: 'artifact',
      }),
    ];
    const edges = [
      makeEdge('edg_sm', 'ent_sam', 'ent_mia', 'friend_of', {
        views: ['entity', 'causal'],
        claimIds: ['clm_ppr_mia'],
      }),
    ];
    const hyperedges = [
      makeHyperedge(
        'hyp_walk',
        'park_walk',
        'Sam Rivera walked Biscuit with Mia SENTINEL_SUMMARY_WALK_BISCUIT',
        [{ role: 'agent', entityId: asEntityId('ent_sam') }],
        { cueTrigger: { kind: 'next_call', fireAt: null, firedAt: null, cancelledAt: null } }
      ),
    ];
    const predictions = [
      makePrediction('prd_check', 'Check in with Sam Rivera SENTINEL_PRED_SUMMARY_SAM', [
        'ent_mia',
      ]),
    ];

    const entityStore: OntologyEntityStore = {
      getById: vi.fn(async () => null),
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

    // 1. ontology-ego-compiler
    const compiled = await compileEgoSnapshot(
      { entityStore, graphStore, predictionStore, snapshotStore },
      OPAQUE_UID,
      { persist: true, now: new Date(T2_ISO), env: ON }
    );
    expect(compiled.ok).toBe(true);

    // 2. ontology-ego-retriever (success + error fallback)
    const res = await retrieveWithEgoGraph(
      { snapshotStore },
      {
        userId: OPAQUE_UID,
        query: 'How is Sam Rivera doing with Mia at 555-0142 SENTINEL_QUERY_SAM?',
        seedEntityIds: [asEntityId('ent_sam')],
        asOf: T2_ISO,
        env: ON,
      }
    );
    expect(res.enabled).toBe(true);

    await retrieveWithEgoGraph(
      {
        snapshotStore: {
          getSnapshot: async () => {
            throw new Error('Sam Rivera example.com SENTINEL_ERR_SAM');
          },
          saveSnapshot: async () => false,
        },
      },
      { userId: OPAQUE_UID, query: 'Sam Rivera Biscuit', env: ON }
    );

    // 3. ontology-ego-snapshot-store (corrupt snapshot warn path)
    fake.docs.set(`bogle_users/${OPAQUE_UID}/ontology_snapshots/ego_v2`, {
      badField: 'Sam Rivera 555-0142 example.com SENTINEL_CORRUPT_SNAPSHOT',
    });
    expect(await snapshotStore.getSnapshot(OPAQUE_UID)).toBeNull();

    // 4. ontology-speculative-prefetch (async rejection + sync throw .catch() warn paths)
    const failingPrefetcher = createSpeculativePrefetcher(
      async () => {
        throw new Error('Sam Rivera prefetch failure');
      },
      { debounceMs: 0 }
    );
    failingPrefetcher.onInterimTranscript(
      'sess_priv_1',
      OPAQUE_UID,
      'How is Sam Rivera doing with Mia and Biscuit at 555-0142',
      ON
    );
    await new Promise<void>((r) => {
      setTimeout(r, 15);
    });
    expect(failingPrefetcher.getStats().errors).toBe(1);

    const syncThrowPrefetcher = createSpeculativePrefetcher(
      () => {
        throw new Error('Mia sync failure');
      },
      { debounceMs: 0 }
    );
    syncThrowPrefetcher.onInterimTranscript(
      'sess_priv_2',
      OPAQUE_UID,
      'Check on Biscuit example.com vet appointment',
      ON
    );
    await new Promise<void>((r) => {
      setTimeout(r, 15);
    });
    expect(syncThrowPrefetcher.getStats().errors).toBe(1);

    // Per-module non-vacuous hit assertion
    expect(MODULE_LOAD_LOGGER_SNAPSHOT.createLoggerCallCount).toBeGreaterThanOrEqual(4);
    for (const mod of [
      'ontology-ego-retriever',
      'ontology-ego-compiler',
      'ontology-ego-snapshot-store',
      'ontology-speculative-prefetch',
    ]) {
      expect(callsForModule(mod).length).toBeGreaterThanOrEqual(1);
    }

    // Zero-PII assertion across ALL captured log payloads (both sentinels AND literal PII)
    const allLogCalls = MODULE_LOAD_LOGGER_SNAPSHOT.instances.flatMap((inst) => [
      ...inst.debug.mock.calls,
      ...inst.info.mock.calls,
      ...inst.warn.mock.calls,
      ...inst.error.mock.calls,
    ]);
    const serialized = JSON.stringify(allLogCalls);
    const forbiddenSubstrings = [
      'Sam Rivera',
      'sam rivera',
      'Mia',
      'Biscuit',
      '555-0142',
      'example.com',
      'how is sam rivera doing',
      'check on biscuit',
      'SENTINEL_NAME_SAM_RIVERA',
      'SENTINEL_NAME_MIA_555_0142',
      'SENTINEL_NAME_BISCUIT_EXAMPLE_COM',
      'SENTINEL_SUMMARY_WALK_BISCUIT',
      'SENTINEL_PRED_SUMMARY_SAM',
      'SENTINEL_QUERY_SAM',
      'SENTINEL_ERR_SAM',
      'SENTINEL_CORRUPT_SNAPSHOT',
    ];
    for (const token of forbiddenSubstrings) {
      expect(serialized).not.toContain(token);
    }
  });
});
