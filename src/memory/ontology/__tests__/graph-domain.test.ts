/**
 * Pure domain tests for OntologyEdge, OntologyHyperedge, OntologyTopic, and OntologyPrediction.
 * Fictional fixtures only (Sam Rivera, Mia, Biscuit, 555-0142, example.com).
 */

import { describe, expect, it } from 'vitest';
import {
  BINARY_PREDICATES,
  GRAPH_VIEWS,
  ONTOLOGY_SCHEMA_VERSION,
  PREDICTION_KINDS,
  asClaimId,
  asConceptId,
  asEdgeId,
  asEntityId,
  asHyperedgeId,
  asTopicId,
  computeBrierError,
  computeDecayedTopicSalience,
  createDefaultCallerAvoidance,
  createDefaultTopicSalience,
  defaultViewsForPredicate,
  isBinaryPredicate,
  isGraphView,
  isHyperedgeLifecycle,
  isPredictionKind,
  isSemanticRole,
  isTerminalPredictionStatus,
  normalizeTopicSlug,
  parseCallerAvoidance,
  parseEdgeCausalMeta,
  parseHyperedgeAffect,
  parseHyperedgeCueTrigger,
  parsePredictionOutcome,
  parsePredictionTimeWindow,
  parseRecommendedIntervention,
  parseRoleBinding,
  parseTopicSalience,
  toOntologyEdge,
  toOntologyHyperedge,
  toOntologyPrediction,
  toOntologyTopic,
} from '../index.js';
import {
  T0_ISO,
  T1_ISO,
  T3_ISO,
  TEST_BELIEF,
  TEST_INTERVENTION,
  TEST_PROVENANCE,
  TEST_TEMPORAL,
  TEST_UID,
} from './graph-test-fixtures.js';

const BASE_EDGE = {
  v: ONTOLOGY_SCHEMA_VERSION,
  userId: TEST_UID,
  sourceId: asEntityId('ent_sam'),
  targetId: asEntityId('ent_mia'),
  predicate: 'friend_of' as const,
  qualifier: 'marathon prep',
  views: ['entity', 'volitional'] as const,
  temporal: TEST_TEMPORAL,
  strength: 0.9,
  belief: TEST_BELIEF,
  valence: 0.8,
  domain: 'people' as const,
  sensitivity: 'ordinary' as const,
  supportingClaimIds: [asClaimId('clm_1')],
  provenance: TEST_PROVENANCE,
  forgottenAt: null,
};

const BASE_HYPEREDGE = {
  v: ONTOLOGY_SCHEMA_VERSION,
  userId: TEST_UID,
  eventConceptId: asConceptId('cnc_vet_visit'),
  trigger: 'vet_appointment',
  summary: 'Sam Rivera and Mia took Biscuit for a vet checkup',
  roles: [
    { role: 'agent' as const, entityId: asEntityId('ent_sam') },
    { role: 'co_participant' as const, entityId: asEntityId('ent_mia'), note: 'drove' },
    { role: 'patient' as const, entityId: asEntityId('ent_biscuit') },
  ],
  temporal: TEST_TEMPORAL,
  lifecycle: 'planned' as const,
  affect: { primaryEmotion: 'concerned', valence: 0.2, intensity: 0.7 },
  cueTrigger: {
    kind: 'date_before' as const,
    fireAt: T3_ISO,
    leadDays: 2,
    firedAt: null,
    cancelledAt: null,
  },
  parentHyperedgeId: null,
  causalPrevIds: [],
  causalNextIds: [],
  evidenceClaimIds: [asClaimId('clm_vet_1')],
  domain: 'health' as const,
  topicIds: [asTopicId('top_biscuit_care')],
  sensitivity: 'ordinary' as const,
  belief: TEST_BELIEF,
  provenance: TEST_PROVENANCE,
  embedding: null,
  forgottenAt: null,
};

const BASE_PREDICTION = {
  v: ONTOLOGY_SCHEMA_VERSION,
  userId: TEST_UID,
  kind: 'Anticipation' as const,
  horizon: 'near_term' as const,
  summary: 'Sam Rivera may feel anxious before Friday vet results',
  rationale: 'Previous Biscuit checkup triggered high stress the evening prior',
  targetEntityIds: [asEntityId('ent_sam'), asEntityId('ent_biscuit')],
  targetHyperedgeIds: [asHyperedgeId('hyp_vet_1')],
  evidenceClaimIds: [asClaimId('clm_vet_1')],
  causalEdgeIds: [asEdgeId('edg_stress_1')],
  dreamRunId: null,
  confidence: 0.78,
  belief: TEST_BELIEF,
  targetWindow: { startAt: T1_ISO, endAt: T3_ISO },
  intervention: TEST_INTERVENTION,
  status: 'active' as const,
  outcome: null,
  domain: 'health' as const,
  sensitivity: 'ordinary' as const,
  createdAt: T1_ISO,
  updatedAt: T1_ISO,
  forgottenAt: null,
};

describe('OntologyEdge domain schema & 5-view indexing', () => {
  it('supports all 5 indexed views and derives defaults per predicate', () => {
    expect(GRAPH_VIEWS).toEqual(['entity', 'temporal', 'causal', 'semantic', 'volitional']);
    for (const v of GRAPH_VIEWS) expect(isGraphView(v)).toBe(true);
    expect(isGraphView('unknown')).toBe(false);
    for (const p of BINARY_PREDICATES) {
      expect(isBinaryPredicate(p)).toBe(true);
      expect(defaultViewsForPredicate(p).length).toBeGreaterThan(0);
    }
    expect(defaultViewsForPredicate('causes')).toContain('causal');
    expect(defaultViewsForPredicate('preceded_by')).toContain('temporal');
    expect(defaultViewsForPredicate('analogous_to')).toContain('semantic');
    expect(defaultViewsForPredicate('commits_to')).toContain('volitional');
  });

  it('parses valid edge with optional causalMeta and rejects malformed payloads', () => {
    const causalMeta = {
      mechanism: 'poor sleep lowers morning resilience',
      lagHours: 24,
      modifiableByCaller: true,
      evidenceCount: 4,
    };
    expect(parseEdgeCausalMeta(causalMeta)).toEqual(causalMeta);
    expect(parseEdgeCausalMeta({ ...causalMeta, lagHours: -1 })).toBeNull();

    const parsed = toOntologyEdge('edg_1', { ...BASE_EDGE, views: [...GRAPH_VIEWS], causalMeta });
    expect(parsed?.views).toEqual(GRAPH_VIEWS);
    expect(parsed?.causalMeta?.evidenceCount).toBe(4);

    expect(toOntologyEdge('bad id!', BASE_EDGE)).toBeNull();
    expect(toOntologyEdge('edg_1', { ...BASE_EDGE, extraKey: true })).toBeNull();
    expect(toOntologyEdge('edg_1', { ...BASE_EDGE, views: [] })).toBeNull();
    expect(toOntologyEdge('edg_1', { ...BASE_EDGE, strength: 1.5 })).toBeNull();
    expect(toOntologyEdge('edg_1', { ...BASE_EDGE, valence: -1.2 })).toBeNull();
  });
});

describe('OntologyHyperedge domain schema (n-ary RoleBinding & R2 cueTrigger)', () => {
  it('parses n-ary roles, affect, lifecycle, and cueTrigger and rejects invalid inputs', () => {
    expect(isSemanticRole('agent')).toBe(true);
    expect(isSemanticRole('bogus')).toBe(false);
    expect(isHyperedgeLifecycle('upcoming')).toBe(true);
    expect(parseRoleBinding({ role: 'agent', entityId: 'ent_sam' })).not.toBeNull();
    expect(parseRoleBinding({ role: 'agent', entityId: 'ent_sam', extra: 1 })).toBeNull();
    expect(parseHyperedgeAffect(BASE_HYPEREDGE.affect)).toEqual(BASE_HYPEREDGE.affect);
    expect(parseHyperedgeCueTrigger(BASE_HYPEREDGE.cueTrigger)).toEqual(BASE_HYPEREDGE.cueTrigger);
    expect(
      parseHyperedgeCueTrigger({ ...BASE_HYPEREDGE.cueTrigger, fireAt: 'not-a-timestamp' })
    ).toBeNull();

    const parsed = toOntologyHyperedge('hyp_vet_1', BASE_HYPEREDGE);
    expect(parsed?.roles).toHaveLength(3);
    expect(parsed?.cueTrigger?.kind).toBe('date_before');
    expect(toOntologyHyperedge('hyp_vet_1', { ...BASE_HYPEREDGE, roles: [] })).toBeNull();
    expect(toOntologyHyperedge('hyp_vet_1', { ...BASE_HYPEREDGE, extra: true })).toBeNull();
    expect(toOntologyHyperedge('hyp_vet_1', { ...BASE_HYPEREDGE, embedding: ['bad'] })).toBeNull();
  });
});

describe('OntologyTopic domain schema (salience decay & callerAvoidance)', () => {
  it('normalizes slugs, decays salience by half-life, and validates callerAvoidance', () => {
    expect(normalizeTopicSlug('  Career  Transition!  ')).toBe('career-transition');
    expect(normalizeTopicSlug('   ')).toBeNull();
    const salience = createDefaultTopicSalience(T0_ISO);
    expect(parseTopicSalience(salience)).toEqual(salience);
    const halfLifeAfter = computeDecayedTopicSalience(
      salience,
      new Date(Date.parse(T0_ISO) + salience.halfLifeDays * 86_400_000).toISOString()
    );
    expect(halfLifeAfter).toBeCloseTo(salience.score / 2, 5);

    const avoidance = createDefaultCallerAvoidance();
    expect(parseCallerAvoidance(avoidance)).toEqual(avoidance);
    expect(
      parseCallerAvoidance({ avoided: true, how: 'explicit_request', setAt: T1_ISO })
    ).not.toBeNull();
    expect(
      parseCallerAvoidance({ avoided: true, how: 'explicit_request', setAt: null })
    ).toBeNull();

    const topic = toOntologyTopic('top_1', {
      v: ONTOLOGY_SCHEMA_VERSION,
      userId: TEST_UID,
      slug: 'biscuit-health',
      label: 'Biscuit Health',
      parentTopicId: null,
      domain: 'health',
      sensitivity: 'ordinary',
      salience,
      callerAvoidance: avoidance,
      forgottenAt: null,
    });
    expect(topic?.slug).toBe('biscuit-health');
    expect(toOntologyTopic('top_1', { slug: 'Bad Slug!', userId: TEST_UID })).toBeNull();
  });
});

describe('OntologyPrediction domain schema (4 kinds, intervention, outcome, Brier)', () => {
  it('validates all 4 prediction kinds, windows, interventions, and terminal outcomes', () => {
    expect(PREDICTION_KINDS).toEqual(['Anticipation', 'Risk', 'Opportunity', 'Prediction']);
    for (const kind of PREDICTION_KINDS) {
      expect(isPredictionKind(kind)).toBe(true);
      expect(toOntologyPrediction('prd_1', { ...BASE_PREDICTION, kind })?.kind).toBe(kind);
    }
    expect(parsePredictionTimeWindow({ startAt: T3_ISO, endAt: T1_ISO })).toBeNull();
    expect(parseRecommendedIntervention(TEST_INTERVENTION)).toEqual(TEST_INTERVENTION);
    expect(computeBrierError(0.8, 1)).toBeCloseTo(0.04, 6);
    expect(isTerminalPredictionStatus('active')).toBe(false);
    expect(isTerminalPredictionStatus('confirmed')).toBe(true);

    const outcome = {
      resolvedAt: T3_ISO,
      outcome: 'confirmed' as const,
      realizedScore: 1,
      brierError: computeBrierError(0.78, 1),
      evidenceClaimIds: [asClaimId('clm_vet_2')],
      evidenceSessionId: 'sess_sam_002',
      callerReaction: 'helpful' as const,
    };
    expect(parsePredictionOutcome(outcome)).toEqual(outcome);
    expect(
      toOntologyPrediction('prd_1', { ...BASE_PREDICTION, status: 'confirmed', outcome })?.outcome
        ?.brierError
    ).toBeCloseTo(0.0484, 5);
    expect(
      toOntologyPrediction('prd_1', { ...BASE_PREDICTION, status: 'active', outcome })
    ).toBeNull();
    expect(
      toOntologyPrediction('prd_1', { ...BASE_PREDICTION, status: 'confirmed', outcome: null })
    ).toBeNull();
    expect(
      toOntologyPrediction('prd_1', { ...BASE_PREDICTION, status: 'falsified', outcome })
    ).toBeNull();
    expect(toOntologyPrediction('prd_1', { ...BASE_PREDICTION, extraKey: 'no' })).toBeNull();
  });
});
