/**
 * Tests for `ontology_snapshots/ego_v2` compilation, single-doc call-start loading,
 * real UTF-8 byte-budget pruning (never clamped/forged), and strict schema/enum parsing.
 *
 * Fictional fixtures only (Sam Rivera, Mia, Biscuit, 555-0142, example.com).
 */

import { describe, expect, it, vi } from 'vitest';
import { fakeFirestore } from '../../../../services/stores/__tests__/fake-firestore.js';
import {
  EGO_SNAPSHOT_DOC_ID,
  EGO_SNAPSHOT_MAX_BYTES,
  asEntityId,
  compileEgoSnapshot,
  firestoreEgoSnapshotStore,
  loadEgoGraph,
  toEgoSnapshotV2,
  type OntologyEntityStore,
  type OntologyGraphStore,
  type OntologyPredictionStore,
} from '../../index.js';
import type { OntologyEntity } from '../../domain/entity.js';
import type { OntologyPrediction } from '../../domain/prediction.js';
import type { OntologyEdge, OntologyHyperedge } from '../../domain/relationship.js';
import {
  T2_ISO,
  T3_ISO,
  TEST_UID,
  makeEdge,
  makeEntity,
  makeHyperedge,
  makePrediction,
} from './retrieval-test-fixtures.js';

const ON = { EGO_GRAPH_RETRIEVAL: 'on' };

function makeStores(data: {
  entities: OntologyEntity[];
  edges: OntologyEdge[];
  hyperedges?: OntologyHyperedge[];
  predictions?: OntologyPrediction[];
}): {
  entityStore: OntologyEntityStore;
  graphStore: OntologyGraphStore;
  predictionStore: OntologyPredictionStore;
} {
  return {
    entityStore: {
      getById: vi.fn(async (_uid, id) => data.entities.find((e) => e.id === id) ?? null),
      getByCanonicalKey: vi.fn(async () => null),
      listByUser: vi.fn(async () => data.entities),
      runTransaction: vi.fn(),
    },
    graphStore: {
      getEdgeById: vi.fn(async () => null),
      listEdges: vi.fn(async () => data.edges),
      listEdgesBySupportingClaim: vi.fn(async () => []),
      getHyperedgeById: vi.fn(async () => null),
      listHyperedges: vi.fn(async () => data.hyperedges ?? []),
      listHyperedgesByEvidenceClaim: vi.fn(async () => []),
      getTopicById: vi.fn(async () => null),
      getTopicBySlug: vi.fn(async () => null),
      listTopics: vi.fn(async () => []),
      runTransaction: vi.fn(),
    },
    predictionStore: {
      getById: vi.fn(async () => null),
      listByUser: vi.fn(async () => data.predictions ?? []),
      listByEvidenceClaim: vi.fn(async () => []),
      runTransaction: vi.fn(),
    },
  };
}

describe('Compiled ontology_snapshots/ego_v2 single-doc loader & real UTF-8 budget', () => {
  it('compiles, persists, loads in 1 read, and enforces exact UTF-8 byteSize on tight & 200/600/200/50 graphs', async () => {
    const fake = fakeFirestore();
    fake.docs.set(`bogle_users/${TEST_UID}`, { displayName: 'Sam Rivera' });
    const snapshotStore = firestoreEgoSnapshotStore(fake.db);

    const entities = [
      makeEntity('ent_sam', 'Sam Rivera', { importance: 0.9 }),
      makeEntity('ent_mia', 'Mia', { importance: 0.85 }),
      makeEntity('ent_biscuit', 'Biscuit', { type: 'artifact', importance: 0.7 }),
    ];
    const edges = [
      makeEdge('edg_sm', 'ent_sam', 'ent_mia', 'friend_of', { views: ['entity'] }),
      makeEdge('edg_sb', 'ent_sam', 'ent_biscuit', 'owns', { views: ['entity'] }),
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
    const predictions = [
      makePrediction('prd_vet', 'Ask how Biscuit did at the vet', ['ent_biscuit']),
    ];
    const stores = makeStores({ entities, edges, hyperedges, predictions });

    const compiled = await compileEgoSnapshot({ ...stores, snapshotStore }, TEST_UID, {
      forgetGeneration: 4,
      persist: true,
      now: new Date(T2_ISO),
      env: ON,
    });
    expect(compiled.ok).toBe(true);
    if (!compiled.ok) return;
    expect(compiled.persisted).toBe(true);
    const exactBytes = Buffer.byteLength(JSON.stringify(compiled.snapshot), 'utf8');
    expect(compiled.snapshot.byteSize).toBe(exactBytes);
    expect(exactBytes).toBeLessThanOrEqual(EGO_SNAPSHOT_MAX_BYTES);

    // 1-read fast path
    const getSnapshotSpy = vi.fn(snapshotStore.getSnapshot);
    const loaded = await loadEgoGraph(
      { snapshotStore: { getSnapshot: getSnapshotSpy, saveSnapshot: snapshotStore.saveSnapshot } },
      TEST_UID,
      { seedEntityIds: [asEntityId('ent_sam')], asOf: T2_ISO, minForgetGeneration: 4 }
    );
    expect(loaded.source).toBe('snapshot');
    expect(getSnapshotSpy).toHaveBeenCalledTimes(1);
    expect(loaded.entities).toHaveLength(3);

    // Stale forgetGeneration -> live fallback
    const fallback = await loadEgoGraph({ ...stores, snapshotStore }, TEST_UID, {
      seedEntityIds: [asEntityId('ent_sam')],
      asOf: T2_ISO,
      minForgetGeneration: 5,
    });
    expect(fallback.source).toBe('live_2hop');

    // Tight byte budget: real UTF-8 bytes MUST be <= 2048 (never clamped/forged)
    const tight = await compileEgoSnapshot(stores, TEST_UID, {
      maxBytes: 2048,
      now: new Date(T2_ISO),
      env: ON,
    });
    expect(tight.ok).toBe(true);
    if (tight.ok) {
      const realTightBytes = Buffer.byteLength(JSON.stringify(tight.snapshot), 'utf8');
      expect(tight.snapshot.byteSize).toBe(realTightBytes);
      expect(realTightBytes).toBeLessThanOrEqual(2048);
    }

    // Impossible tiny budget fails closed instead of forging byteSize
    const impossible = await compileEgoSnapshot(stores, TEST_UID, {
      maxBytes: 32,
      now: new Date(T2_ISO),
      env: ON,
    });
    expect(impossible).toEqual({ ok: false, reason: 'budget_exceeded' });

    // Full-cap 200e / 600ed / 200h / 50p graph prunes cleanly to <= 100 KB real UTF-8 bytes
    const fullEntities = Array.from({ length: 200 }, (_, i) =>
      makeEntity(`ent_f_${i}`, `Fictional Node ${i}`, { importance: 0.4 + (i % 6) * 0.1 })
    );
    const fullEdges = Array.from({ length: 600 }, (_, i) =>
      makeEdge(`edg_f_${i}`, `ent_f_${i % 200}`, `ent_f_${(i * 7 + 1) % 200}`, 'causes', {
        views: ['entity', 'causal'],
      })
    );
    const fullHyps = Array.from({ length: 200 }, (_, i) =>
      makeHyperedge(`hyp_f_${i}`, `event_${i}`, `Detailed fictional event summary number ${i}`, [
        { role: 'agent', entityId: asEntityId(`ent_f_${i % 200}`) },
      ])
    );
    const fullPreds = Array.from({ length: 50 }, (_, i) =>
      makePrediction(`prd_f_${i}`, `Proactive anticipation summary number ${i}`, [`ent_f_${i}`])
    );
    const fullStores = makeStores({
      entities: fullEntities,
      edges: fullEdges,
      hyperedges: fullHyps,
      predictions: fullPreds,
    });
    const fullCompiled = await compileEgoSnapshot({ ...fullStores, snapshotStore }, TEST_UID, {
      persist: true,
      now: new Date(T2_ISO),
      env: ON,
    });
    expect(fullCompiled.ok).toBe(true);
    if (fullCompiled.ok) {
      const realFullBytes = Buffer.byteLength(JSON.stringify(fullCompiled.snapshot), 'utf8');
      expect(fullCompiled.snapshot.byteSize).toBe(realFullBytes);
      expect(realFullBytes).toBeLessThanOrEqual(EGO_SNAPSHOT_MAX_BYTES);
      expect(await snapshotStore.getSnapshot(TEST_UID)).not.toBeNull();
    }

    // Erased account refuses snapshot save
    fake.docs.set(`bogle_users/${TEST_UID}`, { erasing: true });
    expect(
      await compileEgoSnapshot({ ...stores, snapshotStore }, TEST_UID, {
        persist: true,
        now: new Date(T3_ISO),
        env: ON,
      })
    ).toEqual({ ok: false, reason: 'erased' });
  });

  it('strictly rejects oversized byteSize, forged small byteSize, and bogus prediction enums in toEgoSnapshotV2', async () => {
    const stores = makeStores({
      entities: [makeEntity('ent_sam', 'Sam Rivera')],
      edges: [],
      predictions: [makePrediction('prd_ok', 'Ask about the marathon', ['ent_sam'])],
    });
    const compiled = await compileEgoSnapshot(stores, TEST_UID, {
      now: new Date(T2_ISO),
      env: ON,
    });
    expect(compiled.ok).toBe(true);
    if (!compiled.ok) return;

    const { id: _id, ...validPayload } = compiled.snapshot;
    expect(toEgoSnapshotV2(EGO_SNAPSHOT_DOC_ID, validPayload)).not.toBeNull();
    expect(toEgoSnapshotV2('wrong_id', validPayload)).toBeNull();
    expect(toEgoSnapshotV2(EGO_SNAPSHOT_DOC_ID, { ...validPayload, extra: 1 })).toBeNull();

    // Rejects byteSize > EGO_SNAPSHOT_MAX_BYTES
    expect(
      toEgoSnapshotV2(EGO_SNAPSHOT_DOC_ID, {
        ...validPayload,
        byteSize: EGO_SNAPSHOT_MAX_BYTES + 1,
      })
    ).toBeNull();

    // Rejects forged small byteSize when actual UTF-8 payload exceeds 100 KB
    const bigEntities = Array.from({ length: 200 }, (_, i) => ({
      ...validPayload.entities[0],
      id: asEntityId(`ent_big_${i}`),
      canonicalName: 'A'.repeat(110),
      aliases: Array.from({ length: 5 }, (_, k) => `alias_${i}_${k}_${'x'.repeat(80)}`),
    }));
    expect(
      toEgoSnapshotV2(EGO_SNAPSHOT_DOC_ID, {
        ...validPayload,
        entities: bigEntities,
        byteSize: 512,
      })
    ).toBeNull();

    // Rejects bogus enum strings on prediction fields
    const basePred = validPayload.predictions[0];
    for (const badPatch of [
      { horizon: 'BOGUS_HORIZON' },
      { ownerPersonaId: 'BOGUS_PERSONA' },
      { channel: 'BOGUS_CHANNEL' },
      { status: 'BOGUS_STATUS' },
    ]) {
      expect(
        toEgoSnapshotV2(EGO_SNAPSHOT_DOC_ID, {
          ...validPayload,
          predictions: [{ ...basePred, ...badPatch }],
        })
      ).toBeNull();
    }
  });
});
