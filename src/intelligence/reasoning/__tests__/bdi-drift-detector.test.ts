/**
 * Unit tests for PR 5.2 BDI Goal-Value-Action Drift Detector.
 *
 * Verifies:
 * - Concrete misalignment detection between stated Desires/Values/Goals and observed Actions
 * - Exact provenance claim IDs, confidence scores, and non-judgmental reflection phrasing
 * - Staleness bounds (stale desires/actions excluded) & Wrosch disengagement detection
 * - Fail-closed suppression (`hold_off`) during crisis, minor hold, sensitive tiers, or high distress
 * - Strict flag-off (`ONTOLOGY_CAUSAL_BDI=off` / default) zero-work no-op
 *
 * Fictional fixtures only (Sam Rivera, Mia, Biscuit, 555-0142, example.com).
 */

import { describe, expect, it } from 'vitest';
import {
  asClaimId,
  asConceptId,
  asEdgeId,
  asEntityId,
  asHyperedgeId,
  type OntologyEdge,
  type OntologyHyperedge,
} from '../../../memory/ontology/index.js';
import {
  detectBdiDrift,
  type BdiActionObservation,
  type BdiDesireRecord,
  type CausalEdgeRecord,
} from '../index.js';

const ON = { ONTOLOGY_CAUSAL_BDI: 'on' };
const OFF = { ONTOLOGY_CAUSAL_BDI: 'off' };
const NOW = '2026-12-09T15:00:00.000Z';

const BELIEF = {
  mean: 0.9,
  variance: 0.04,
  observationCount: 4,
  calibrationBucket: 'direct_confirmed' as const,
};
const TEMPORAL = {
  validFrom: '2026-11-15T00:00:00.000Z',
  validTo: null,
  eventDate: '2026-12-05',
  recordedAt: '2026-12-05T10:00:00.000Z',
  supersededAt: null,
  lastConfirmedAt: '2026-12-05T10:00:00.000Z',
  callerTimeZone: 'America/New_York',
  temporalCertainty: 'exact' as const,
};
const PROVENANCE = {
  speaker: 'caller' as const,
  personaId: 'ferni',
  sourceKind: 'voice_turn' as const,
  sessionId: 'sess_sam_001',
  turnId: 'turn_2',
  utteredAt: '2026-12-05T10:00:00.000Z',
  charSpan: null,
  quoteHash: 'sha256_sam_bdi',
  quotePreview: null,
  externalUri: null,
  kind: 'claim' as const,
};

function makeDesire(id: string, overrides: Partial<BdiDesireRecord> = {}): BdiDesireRecord {
  return {
    entityId: id,
    kind: 'goal',
    priority: 0.9,
    claimIds: [`clm_desire_${id}`],
    belief: BELIEF,
    temporal: TEMPORAL,
    sensitivity: 'ordinary',
    forgottenAt: null,
    ...overrides,
  };
}

function makeAction(
  claimId: string,
  targetDesireEntityId: string,
  outcome: BdiActionObservation['outcome'],
  observedAt: string,
  overrides: Partial<BdiActionObservation> = {}
): BdiActionObservation {
  return {
    claimId,
    targetDesireEntityId,
    outcome,
    observedAt,
    belief: BELIEF,
    forgottenAt: null,
    ...overrides,
  };
}

function makeConflictEdge(
  id: string,
  actionId: string,
  goalId: string
): OntologyEdge & CausalEdgeRecord {
  return {
    v: 2,
    id: asEdgeId(id),
    userId: 'u-sam-rivera',
    sourceId: asEntityId(actionId),
    targetId: asEntityId(goalId),
    predicate: 'conflicts_with',
    qualifier: null,
    views: ['causal', 'volitional'],
    temporal: TEMPORAL,
    strength: 0.88,
    valence: -0.7,
    belief: BELIEF,
    causalMeta: {
      mechanism: 'schedule_conflict',
      lagHours: 2,
      modifiableByCaller: true,
      evidenceCount: 2,
    },
    supportingClaimIds: [asClaimId('clm_edge_late_sprint')],
    provenance: PROVENANCE,
    domain: 'people',
    sensitivity: 'ordinary',
    forgottenAt: null,
  };
}

function makeDriftHyperedge(id: string, actionId: string, goalId: string): OntologyHyperedge {
  return {
    v: 2,
    id: asHyperedgeId(id),
    userId: 'u-sam-rivera',
    eventConceptId: asConceptId('cnc_dinner'),
    trigger: 'late_work',
    summary: 'Working past 8pm skipped dinner with Mia',
    roles: [
      { role: 'cause', entityId: asEntityId(actionId) },
      { role: 'affected_goal', entityId: asEntityId(goalId) },
    ],
    temporal: TEMPORAL,
    lifecycle: 'happened',
    affect: { primaryEmotion: 'guilt', valence: -0.75, intensity: 0.8 },
    parentHyperedgeId: null,
    causalPrevIds: [],
    causalNextIds: [],
    evidenceClaimIds: [asClaimId('clm_hyper_missed_dinner')],
    domain: 'people',
    topicIds: [],
    belief: BELIEF,
    provenance: PROVENANCE,
    sensitivity: 'ordinary',
    embedding: null,
    forgottenAt: null,
  };
}

describe('BDI Goal-Value-Action Drift Detector', () => {
  it('returns strict no-op when ONTOLOGY_CAUSAL_BDI flag is off or unset', () => {
    const desires = [makeDesire('ent_goal_dinner')];
    const actions = [
      makeAction('clm_act_1', 'ent_goal_dinner', 'conflicting', '2026-12-07T10:00:00.000Z'),
    ];
    expect(detectBdiDrift({ desires, actions, nowIso: NOW, env: OFF })).toEqual({
      enabled: false,
      insights: [],
      evaluatedDesires: 0,
      skippedStaleCount: 0,
      skippedForgottenCount: 0,
    });
    expect(detectBdiDrift({ desires, actions, nowIso: NOW, env: {} }).enabled).toBe(false);
  });

  it('detects concrete Goal-Value-Action misalignment with exact provenance claim IDs and non-judgmental framing', () => {
    const desire = makeDesire('ent_goal_dinner');
    const actions = [
      makeAction('clm_obs_1', 'ent_goal_dinner', 'conflicting', '2026-12-04T20:00:00.000Z'),
      makeAction('clm_obs_2', 'ent_goal_dinner', 'slipped', '2026-12-07T20:00:00.000Z'),
      makeAction('clm_obs_forgotten', 'ent_goal_dinner', 'aligned', '2026-12-08T20:00:00.000Z', {
        forgottenAt: '2026-12-08T21:00:00.000Z',
      }),
    ];
    const edge = makeConflictEdge('edg_conflict', 'ent_act_sprint', 'ent_goal_dinner');
    const hyperedge = makeDriftHyperedge('hyp_conflict', 'ent_act_sprint', 'ent_goal_dinner');

    const res = detectBdiDrift({
      desires: [desire],
      actions,
      edges: [edge],
      hyperedges: [hyperedge],
      nowIso: NOW,
      env: ON,
    });

    expect(res.enabled).toBe(true);
    expect(res.evaluatedDesires).toBe(1);
    expect(res.insights).toHaveLength(1);
    const insight = res.insights[0]!;
    expect(insight.desireEntityId).toBe('ent_goal_dinner');
    expect(insight.driftScore).toBeGreaterThanOrEqual(0.65);
    expect(insight.confidence).toBeGreaterThan(0.5);
    expect(insight.posture).toBe('gentle_reflection');
    expect(insight.suppressedForSafety).toBe(false);
    expect(insight.provenanceClaimIds).toEqual([
      'clm_desire_ent_goal_dinner',
      'clm_edge_late_sprint',
      'clm_hyper_missed_dinner',
      'clm_obs_1',
      'clm_obs_2',
    ]);
    expect(insight.provenanceClaimIds).not.toContain('clm_obs_forgotten');
    expect(insight.supportingEdgeIds).toEqual(['edg_conflict']);
    expect(insight.supportingHyperedgeIds).toEqual(['hyp_conflict']);
    expect(insight.framingHint).not.toMatch(/failed|hypocrite|broken|lazy/i);
  });

  it('respects staleness bounds, skips forgotten desires, and triggers Wrosch disengagement over >=21d span', () => {
    const staleDesire = makeDesire('ent_goal_old', {
      temporal: {
        ...TEMPORAL,
        recordedAt: '2026-07-01T10:00:00.000Z',
        lastConfirmedAt: '2026-07-01T10:00:00.000Z',
      },
    });
    const forgottenDesire = makeDesire('ent_goal_forgotten', {
      forgottenAt: '2026-12-01T10:00:00.000Z',
    });
    const longStalled = makeDesire('ent_goal_marathon', {
      temporal: {
        ...TEMPORAL,
        recordedAt: '2026-11-05T10:00:00.000Z',
        lastConfirmedAt: '2026-11-05T10:00:00.000Z',
      },
    });
    const actions = [
      makeAction('clm_m1', 'ent_goal_marathon', 'slipped', '2026-11-10T10:00:00.000Z'),
      makeAction('clm_m2', 'ent_goal_marathon', 'conflicting', '2026-12-06T10:00:00.000Z'),
      makeAction('clm_old_1', 'ent_goal_old', 'conflicting', '2026-07-05T10:00:00.000Z'),
    ];

    const res = detectBdiDrift({
      desires: [staleDesire, forgottenDesire, longStalled],
      actions,
      stalenessMaxDays: 60,
      nowIso: NOW,
      env: ON,
    });

    expect(res.skippedForgottenCount).toBe(1);
    expect(res.skippedStaleCount).toBe(1);
    expect(res.insights.some((i) => i.desireEntityId === 'ent_goal_old')).toBe(false);
    const wrosch = res.insights.find((i) => i.desireEntityId === 'ent_goal_marathon');
    expect(wrosch).toBeDefined();
    expect(wrosch!.posture).toBe('wrosch_disengagement');
    expect(wrosch!.observationSpanDays).toBeGreaterThanOrEqual(21);
  });

  it('fails closed with hold_off posture under crisis, minor hold, high distress, or sensitive desire tier', () => {
    const desire = makeDesire('ent_goal_dinner');
    const sensitiveDesire = makeDesire('ent_goal_sensitive', { sensitivity: 'let_them_lead' });
    const actions = [
      makeAction('clm_a1', 'ent_goal_dinner', 'conflicting', '2026-12-06T10:00:00.000Z'),
      makeAction('clm_a2', 'ent_goal_dinner', 'conflicting', '2026-12-08T10:00:00.000Z'),
      makeAction('clm_s1', 'ent_goal_sensitive', 'conflicting', '2026-12-08T10:00:00.000Z'),
    ];

    for (const safety of [
      { crisisActive: true },
      { minorHoldActive: true },
      { distressLevel: 0.85 },
    ]) {
      const res = detectBdiDrift({ desires: [desire], actions, safety, nowIso: NOW, env: ON });
      expect(res.insights).toHaveLength(1);
      expect(res.insights[0]!.posture).toBe('hold_off');
      expect(res.insights[0]!.suppressedForSafety).toBe(true);
    }

    const resTier = detectBdiDrift({ desires: [sensitiveDesire], actions, nowIso: NOW, env: ON });
    expect(resTier.insights[0]!.posture).toBe('hold_off');
    expect(resTier.insights[0]!.suppressedForSafety).toBe(true);
  });
});
