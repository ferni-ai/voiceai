/**
 * Unit tests for PR 5.2 BDI Goal-Value-Action Drift Detector.
 *
 * Fictional fixtures only (Sam Rivera, Mia, Biscuit, 555-0142, example.com).
 */

import { describe, expect, it } from 'vitest';
import { asClaimId, asEntityId } from '../../../memory/ontology/index.js';
import { detectBdiDrift, type BdiActionObservation, type BdiDesireRecord } from '../index.js';
import {
  NOW_ISO,
  TEST_BELIEF,
  TEST_TEMPORAL,
  makeTestEdge,
  makeTestHyperedge,
} from './test-fixtures.js';

const ON = { ONTOLOGY_CAUSAL_BDI: 'on' };
const OFF = { ONTOLOGY_CAUSAL_BDI: 'off' };

function makeDesire(id: string, overrides: Partial<BdiDesireRecord> = {}): BdiDesireRecord {
  return {
    entityId: id,
    kind: 'goal',
    priority: 0.9,
    claimIds: [`clm_desire_${id}`],
    belief: TEST_BELIEF,
    temporal: TEST_TEMPORAL,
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
    belief: TEST_BELIEF,
    forgottenAt: null,
    ...overrides,
  };
}

function makeConflictEdge(id: string, actionId: string, goalId: string, extra = {}) {
  return makeTestEdge(id, actionId, goalId, {
    predicate: 'conflicts_with',
    views: ['causal', 'volitional'],
    strength: 0.88,
    valence: -0.7,
    supportingClaimIds: [asClaimId(`clm_${id}`)],
    ...extra,
  });
}

function makeDriftHyperedge(id: string, actionId: string, goalId: string, extra = {}) {
  return makeTestHyperedge(id, actionId, goalId, {
    summary: 'Working past 8pm skipped dinner with Mia',
    roles: [
      { role: 'cause', entityId: asEntityId(actionId) },
      { role: 'affected_goal', entityId: asEntityId(goalId) },
    ],
    affect: { primaryEmotion: 'guilt', valence: -0.75, intensity: 0.8 },
    evidenceClaimIds: [asClaimId(`clm_${id}`)],
    ...extra,
  });
}

describe('BDI Goal-Value-Action Drift Detector', () => {
  it('returns strict no-op when ONTOLOGY_CAUSAL_BDI flag is off or unset', () => {
    const desires = [makeDesire('ent_goal_dinner')];
    const actions = [
      makeAction('clm_act_1', 'ent_goal_dinner', 'conflicting', '2026-12-07T10:00:00.000Z'),
    ];
    expect(detectBdiDrift({ desires, actions, nowIso: NOW_ISO, env: OFF })).toEqual({
      enabled: false,
      insights: [],
      evaluatedDesires: 0,
      skippedStaleCount: 0,
      skippedForgottenCount: 0,
    });
    expect(detectBdiDrift({ desires, actions, nowIso: NOW_ISO, env: {} }).enabled).toBe(false);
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
      nowIso: NOW_ISO,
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
      'clm_edg_conflict',
      'clm_hyp_conflict',
      'clm_obs_1',
      'clm_obs_2',
    ]);
    expect(insight.provenanceClaimIds).not.toContain('clm_obs_forgotten');
    expect(insight.supportingEdgeIds).toEqual(['edg_conflict']);
    expect(insight.supportingHyperedgeIds).toEqual(['hyp_conflict']);
    expect(insight.framingHint).not.toMatch(/failed|hypocrite|broken|lazy/i);
  });

  it('excludes retracted, invalidated, quarantined, superseded, and expired edges & hyperedges from drift score and provenance', () => {
    const desire = makeDesire('ent_goal_dinner');
    const alignedActions = [
      makeAction('clm_align_1', 'ent_goal_dinner', 'aligned', '2026-12-06T20:00:00.000Z'),
      makeAction('clm_align_2', 'ent_goal_dinner', 'aligned', '2026-12-08T20:00:00.000Z'),
    ];
    const badEdges = [
      makeConflictEdge('edg_retracted', 'ent_act', 'ent_goal_dinner', {
        retractedAt: '2026-12-08T00:00:00.000Z',
      }),
      makeConflictEdge('edg_invalidated', 'ent_act', 'ent_goal_dinner', {
        invalidatedAt: '2026-12-08T00:00:00.000Z',
      }),
      makeConflictEdge('edg_quarantined', 'ent_act', 'ent_goal_dinner', {
        epistemicState: 'quarantined',
      }),
      makeConflictEdge('edg_superseded_ep', 'ent_act', 'ent_goal_dinner', {
        epistemicState: 'superseded',
      }),
      makeConflictEdge('edg_expired', 'ent_act', 'ent_goal_dinner', {
        temporal: { ...TEST_TEMPORAL, validTo: '2026-12-05T00:00:00.000Z' },
      }),
    ];
    const badHyperedges = [
      makeDriftHyperedge('hyp_expired', 'ent_act', 'ent_goal_dinner', {
        temporal: { ...TEST_TEMPORAL, validTo: '2026-12-05T00:00:00.000Z' },
      }),
      makeDriftHyperedge('hyp_cancelled', 'ent_act', 'ent_goal_dinner', { lifecycle: 'cancelled' }),
      makeDriftHyperedge('hyp_forgotten', 'ent_act', 'ent_goal_dinner', {
        forgottenAt: '2026-12-08T00:00:00.000Z',
      }),
    ];

    // With only aligned actions + excluded edges/hyperedges, zero drift should be emitted.
    const cleanRes = detectBdiDrift({
      desires: [desire],
      actions: alignedActions,
      edges: badEdges,
      hyperedges: badHyperedges,
      nowIso: NOW_ISO,
      env: ON,
    });
    expect(cleanRes.insights).toEqual([]);

    // With one real conflicting action + excluded edges/hyperedges, excluded IDs must never leak or inflate drift.
    const baseline = detectBdiDrift({
      desires: [desire],
      actions: [
        makeAction(
          'clm_real_conflict',
          'ent_goal_dinner',
          'conflicting',
          '2026-12-07T20:00:00.000Z'
        ),
      ],
      nowIso: NOW_ISO,
      env: ON,
    });
    const withExcluded = detectBdiDrift({
      desires: [desire],
      actions: [
        makeAction(
          'clm_real_conflict',
          'ent_goal_dinner',
          'conflicting',
          '2026-12-07T20:00:00.000Z'
        ),
      ],
      edges: badEdges,
      hyperedges: badHyperedges,
      nowIso: NOW_ISO,
      env: ON,
    });
    expect(withExcluded.insights).toHaveLength(1);
    expect(withExcluded.insights[0]!.driftScore).toBe(baseline.insights[0]!.driftScore);
    expect(withExcluded.insights[0]!.supportingEdgeIds).toEqual([]);
    expect(withExcluded.insights[0]!.supportingHyperedgeIds).toEqual([]);
    expect(withExcluded.insights[0]!.provenanceClaimIds).toEqual([
      'clm_desire_ent_goal_dinner',
      'clm_real_conflict',
    ]);
  });

  it('respects staleness bounds, skips forgotten desires, and triggers Wrosch disengagement over >=21d span', () => {
    const staleDesire = makeDesire('ent_goal_old', {
      temporal: {
        ...TEST_TEMPORAL,
        recordedAt: '2026-07-01T10:00:00.000Z',
        lastConfirmedAt: '2026-07-01T10:00:00.000Z',
      },
    });
    const forgottenDesire = makeDesire('ent_goal_forgotten', {
      forgottenAt: '2026-12-01T10:00:00.000Z',
    });
    const longStalled = makeDesire('ent_goal_marathon', {
      temporal: {
        ...TEST_TEMPORAL,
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
      nowIso: NOW_ISO,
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
      const res = detectBdiDrift({ desires: [desire], actions, safety, nowIso: NOW_ISO, env: ON });
      expect(res.insights).toHaveLength(1);
      expect(res.insights[0]!.posture).toBe('hold_off');
      expect(res.insights[0]!.suppressedForSafety).toBe(true);
    }

    const resTier = detectBdiDrift({
      desires: [sensitiveDesire],
      actions,
      nowIso: NOW_ISO,
      env: ON,
    });
    expect(resTier.insights[0]!.posture).toBe('hold_off');
    expect(resTier.insights[0]!.suppressedForSafety).toBe(true);
  });
});
