/**
 * Integration tests for PR 2.2 5-view edges, n-ary hyperedges, topics, predictions,
 * evidence-claim forget cascade, and module-level logger spy privacy snapshot.
 *
 * Module-level logger spy snapshot is captured at module load time BEFORE Vitest
 * clearMocks runs, proving BOTH non-vacuous spy hits AND zero PII leaks.
 *
 * Fictional fixtures only (Sam Rivera, Mia, Biscuit, 555-0142, example.com).
 */

import { describe, expect, it, vi } from 'vitest';
import { fakeFirestore } from '../../../services/stores/__tests__/fake-firestore.js';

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

vi.mock('../../../utils/safe-logger.js', () => ({
  createLogger: capturedLoggers.createLoggerSpy,
}));

import {
  asClaimId,
  asEdgeId,
  asEntityId,
  cascadeForgetEvidenceClaim,
  firestoreOntologyGraphStore,
  firestoreOntologyPredictionStore,
  queryEdges,
  queryHyperedges,
  queryPredictions,
  queryTopics,
  resolvePredictionOutcome,
  upsertEdge,
  upsertHyperedge,
  upsertPrediction,
  upsertTopic,
} from '../index.js';
import {
  T1_ISO,
  T2_ISO,
  T3_ISO,
  TEST_BELIEF,
  TEST_INTERVENTION,
  TEST_PROVENANCE,
  TEST_TEMPORAL,
  TEST_UID,
  anticipationPredictionInput,
  vetHyperedgeInput,
} from './graph-test-fixtures.js';

// Snapshot taken at module load time BEFORE Vitest's clearMocks can wipe createLoggerSpy calls.
const MODULE_LOAD_LOGGER_SNAPSHOT = {
  createLoggerCallCount: capturedLoggers.createLoggerSpy.mock.calls.length,
  registeredModules: capturedLoggers.instances.map((l) => l.module),
  instances: [...capturedLoggers.instances],
};

const ON = { ONTOLOGY_CORE: 'on' };
const T1 = new Date(T1_ISO);
const T2 = new Date(T2_ISO);
const T3 = new Date(T3_ISO);

describe('5-view edges, n-ary hyperedges, topics, predictions & forget cascade', () => {
  it('persists graph & predictions, cascades forget to dependents, and emits zero-PII logs', async () => {
    const fake = fakeFirestore();
    fake.docs.set(`bogle_users/${TEST_UID}`, { displayName: 'Sam Rivera' });
    const graphStore = firestoreOntologyGraphStore(fake.db);
    const predictionStore = firestoreOntologyPredictionStore(fake.db);
    const claimForget = asClaimId('clm_vet_shared');
    const claimKeep = asClaimId('clm_marathon_keep');

    const e1 = await upsertEdge(
      graphStore,
      TEST_UID,
      {
        sourceId: asEntityId('ent_sam'),
        targetId: asEntityId('ent_biscuit'),
        predicate: 'causes',
        views: ['causal', 'temporal', 'entity'],
        temporal: TEST_TEMPORAL,
        strength: 0.85,
        belief: TEST_BELIEF,
        valence: -0.3,
        domain: 'health',
        supportingClaimIds: [claimForget],
        provenance: TEST_PROVENANCE,
      },
      ON
    );
    expect(e1.ok).toBe(true);

    const eKeep = await upsertEdge(
      graphStore,
      TEST_UID,
      {
        sourceId: asEntityId('ent_sam'),
        targetId: asEntityId('ent_mia'),
        predicate: 'commits_to',
        views: ['volitional', 'semantic'],
        temporal: TEST_TEMPORAL,
        strength: 0.9,
        belief: TEST_BELIEF,
        valence: 0.8,
        domain: 'practice',
        supportingClaimIds: [claimKeep],
        provenance: TEST_PROVENANCE,
      },
      ON
    );
    expect(eKeep.ok).toBe(true);
    expect(await queryEdges(graphStore, TEST_UID, { view: 'causal' }, ON)).toHaveLength(1);
    expect(await queryEdges(graphStore, TEST_UID, { view: 'volitional' }, ON)).toHaveLength(1);
    expect(
      await queryEdges(graphStore, TEST_UID, { entityId: asEntityId('ent_mia') }, ON)
    ).toHaveLength(1);

    const h1 = await upsertHyperedge(graphStore, TEST_UID, vetHyperedgeInput(claimForget), ON);
    expect(h1.ok).toBe(true);
    expect(
      await queryHyperedges(
        graphStore,
        TEST_UID,
        { entityId: asEntityId('ent_biscuit'), lifecycle: 'planned' },
        ON
      )
    ).toHaveLength(1);

    const t1 = await upsertTopic(
      graphStore,
      TEST_UID,
      {
        slug: 'Biscuit Vet Care',
        label: 'SENTINEL_TOPIC_BISCUIT',
        domain: 'health',
        callerAvoidance: { avoided: true, how: 'explicit_request', setAt: T1_ISO },
        at: T1,
      },
      ON
    );
    expect(t1.ok && t1.topic.slug === 'biscuit-vet-care').toBe(true);
    expect(await queryTopics(graphStore, TEST_UID, { domain: 'health' }, ON)).toHaveLength(1);

    const pForget = await upsertPrediction(
      predictionStore,
      TEST_UID,
      anticipationPredictionInput(claimForget, e1.ok ? [e1.edge.id] : [], T1),
      ON
    );
    expect(pForget.ok).toBe(true);

    const pKeep = await upsertPrediction(
      predictionStore,
      TEST_UID,
      {
        kind: 'Opportunity',
        horizon: 'medium_term',
        summary: 'Half-marathon milestone with Mia',
        rationale: 'Consistent weekly long runs',
        targetEntityIds: [asEntityId('ent_sam'), asEntityId('ent_mia')],
        evidenceClaimIds: [claimKeep],
        confidence: 0.75,
        belief: TEST_BELIEF,
        targetWindow: { startAt: T1_ISO, endAt: T3_ISO },
        intervention: TEST_INTERVENTION,
        domain: 'practice',
        at: T1,
      },
      ON
    );
    expect(pKeep.ok).toBe(true);
    if (!pKeep.ok) return;

    const resolved = await resolvePredictionOutcome(
      predictionStore,
      TEST_UID,
      pKeep.prediction.id,
      {
        resolvedAt: T2_ISO,
        outcome: 'confirmed',
        realizedScore: 1,
        brierError: null,
        evidenceClaimIds: [claimKeep],
        evidenceSessionId: 'sess_sam_002',
      },
      { at: T2, env: ON }
    );
    expect(resolved.ok && resolved.prediction.outcome?.brierError === 0.0625).toBe(true);
    expect(
      await queryPredictions(
        predictionStore,
        TEST_UID,
        { kind: 'Opportunity', status: 'confirmed' },
        ON
      )
    ).toHaveLength(1);

    fake.docs.set(`bogle_users/${TEST_UID}/ontology_edges/edg_corrupt`, {
      quotePreview: 'SENTINEL_CORRUPT_EMAIL_EXAMPLE_COM',
    });
    expect(await graphStore.getEdgeById(TEST_UID, asEdgeId('edg_corrupt'))).toBeNull();

    const cascade = await cascadeForgetEvidenceClaim(
      { graphStore, predictionStore },
      TEST_UID,
      claimForget,
      { at: T2, env: ON }
    );
    expect(cascade.ok).toBe(true);
    if (!cascade.ok) return;
    expect(cascade.forgottenEdgeIds).toHaveLength(1);
    expect(cascade.forgottenHyperedgeIds).toHaveLength(1);
    expect(cascade.forgottenPredictionIds).toHaveLength(1);
    expect(await queryEdges(graphStore, TEST_UID, {}, ON)).toHaveLength(1);
    expect(await queryHyperedges(graphStore, TEST_UID, {}, ON)).toHaveLength(0);
    expect(await queryPredictions(predictionStore, TEST_UID, {}, ON)).toHaveLength(1);

    const second = await cascadeForgetEvidenceClaim(
      { graphStore, predictionStore },
      TEST_UID,
      claimForget,
      { at: T3, env: ON }
    );
    expect(
      second.ok &&
        second.forgottenEdgeIds.length === 0 &&
        second.forgottenHyperedgeIds.length === 0 &&
        second.forgottenPredictionIds.length === 0
    ).toBe(true);

    expect(MODULE_LOAD_LOGGER_SNAPSHOT.createLoggerCallCount).toBeGreaterThanOrEqual(5);
    expect(MODULE_LOAD_LOGGER_SNAPSHOT.registeredModules).toEqual(
      expect.arrayContaining([
        'ontology-graph-writer',
        'ontology-prediction-writer',
        'ontology-forget-cascade',
        'ontology-graph-store',
        'ontology-prediction-store',
      ])
    );
    const allCalls = MODULE_LOAD_LOGGER_SNAPSHOT.instances.flatMap((inst) => [
      ...inst.debug.mock.calls,
      ...inst.info.mock.calls,
      ...inst.warn.mock.calls,
      ...inst.error.mock.calls,
    ]);
    expect(allCalls.length).toBeGreaterThanOrEqual(7);
    const serialized = JSON.stringify(allCalls);
    for (const sentinel of [
      'SENTINEL_QUOTE_SAM_RIVERA_555_0142',
      'SENTINEL_HINT_BISCUIT_EXAMPLE_COM',
      'SENTINEL_SUMMARY_MIA_BISCUIT',
      'SENTINEL_TOPIC_BISCUIT',
      'SENTINEL_PRED_SUMMARY_SAM',
      'SENTINEL_PRED_RATIONALE_555_0142',
      'SENTINEL_CORRUPT_EMAIL_EXAMPLE_COM',
    ]) {
      expect(serialized).not.toContain(sentinel);
    }
  });
});
