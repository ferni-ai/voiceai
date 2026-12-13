/**
 * Unit & integration tests for PR 5.2 Personal Causal Graph & 3-Hop Counterfactual Reasoner.
 *
 * Fictional fixtures only (Sam Rivera, Mia, Biscuit, 555-0142, example.com).
 */

import { describe, expect, it } from 'vitest';
import {
  HOP_CONFIDENCE_DECAY,
  MAX_CAUSAL_HOPS,
  isActiveCausalEdge,
  simulateCounterfactual,
  traverseCausalGraph,
} from '../index.js';
import { NOW_ISO, TEST_TEMPORAL, makeTestEdge, makeTestHyperedge } from './test-fixtures.js';

const ON = { ONTOLOGY_CAUSAL_BDI: 'on' };
const OFF = { ONTOLOGY_CAUSAL_BDI: 'off' };

describe('Personal Causal Graph & 3-Hop Counterfactual Reasoner', () => {
  it('is a strict zero-work no-op when ONTOLOGY_CAUSAL_BDI flag is off or unset', () => {
    const edges = [makeTestEdge('edg_1', 'ent_sleep', 'ent_focus')];
    expect(
      traverseCausalGraph({ startEntityId: 'ent_sleep', edges, nowIso: NOW_ISO, env: OFF })
    ).toEqual({
      enabled: false,
      startEntityId: 'ent_sleep',
      paths: [],
      excludedEdgeCount: 0,
      excludedHyperedgeCount: 0,
    });
    expect(
      simulateCounterfactual({
        sourceEntityId: 'ent_sleep',
        delta: 0.5,
        edges,
        nowIso: NOW_ISO,
        env: {},
      })
    ).toEqual({
      enabled: false,
      sourceEntityId: 'ent_sleep',
      delta: 0.5,
      effects: [],
      modifiableLevers: [],
      excludedEdgeCount: 0,
      excludedHyperedgeCount: 0,
      epistemicFraming: 'hypothesized',
    });
  });

  it('bounds traversal strictly to 3 hops with confidence decay and lag window summation', () => {
    const edges = [
      makeTestEdge('edg_1', 'ent_caffeine', 'ent_sleep', {
        predicate: 'blocks',
        lagDays: 0.5,
        causalStrength: 0.9,
      }),
      makeTestEdge('edg_2', 'ent_sleep', 'ent_patience', {
        predicate: 'enables',
        lagDays: 1,
        causalStrength: 0.85,
      }),
      makeTestEdge('edg_3', 'ent_patience', 'ent_mia_dinner', {
        predicate: 'enables',
        lagDays: 0.5,
        causalStrength: 0.8,
      }),
      makeTestEdge('edg_4', 'ent_mia_dinner', 'ent_beyond_hop3', {
        predicate: 'causes',
        lagDays: 2,
        causalStrength: 0.95,
      }),
    ];

    const res = simulateCounterfactual({
      sourceEntityId: 'ent_caffeine',
      delta: -0.8,
      edges,
      nowIso: NOW_ISO,
      env: ON,
    });

    expect(res.enabled).toBe(true);
    expect(res.epistemicFraming).toBe('hypothesized');
    const targets = res.effects.map((e) => e.entityId);
    expect(targets).toEqual(
      expect.arrayContaining(['ent_sleep', 'ent_patience', 'ent_mia_dinner'])
    );
    expect(targets).not.toContain('ent_beyond_hop3');

    const dinner = res.effects.find((e) => e.entityId === 'ent_mia_dinner')!;
    expect(dinner.minHops).toBe(MAX_CAUSAL_HOPS);
    expect(dinner.netDirection).toBe('increase');
    expect(dinner.expectedDelta).toBeGreaterThan(0);
    expect(dinner.lagWindowDays).toEqual({ minDays: 2, maxDays: 2 });
    expect(dinner.confidence).toBeLessThan(Math.pow(HOP_CONFIDENCE_DECAY, 3) + 0.001);
    expect(dinner.provenanceClaimIds).toEqual(['clm_edg_1', 'clm_edg_2', 'clm_edg_3']);
    expect(res.modifiableLevers.length).toBeGreaterThanOrEqual(1);
  });

  it('handles cyclic causal graphs and self-loops safely with zero stack overflow', () => {
    const edges = [
      makeTestEdge('edg_self', 'ent_stress', 'ent_stress'),
      makeTestEdge('edg_ab', 'ent_stress', 'ent_insomnia'),
      makeTestEdge('edg_bc', 'ent_insomnia', 'ent_fatigue'),
      makeTestEdge('edg_ca', 'ent_fatigue', 'ent_stress'),
      makeTestEdge('edg_ba', 'ent_insomnia', 'ent_stress'),
      makeTestEdge('edg_cd', 'ent_fatigue', 'ent_biscuit_walk', { predicate: 'blocks' }),
    ];

    const traversal = traverseCausalGraph({
      startEntityId: 'ent_stress',
      edges,
      direction: 'both',
      maxHops: 99,
      nowIso: NOW_ISO,
      env: ON,
    });

    expect(traversal.enabled).toBe(true);
    expect(traversal.paths.length).toBeGreaterThan(0);
    expect(traversal.paths.every((p) => p.hops <= MAX_CAUSAL_HOPS)).toBe(true);
    expect(traversal.paths.every((p) => p.targetEntityId !== 'ent_stress')).toBe(true);
    expect(traversal.paths.some((p) => p.targetEntityId === 'ent_biscuit_walk')).toBe(true);
  });

  it('strictly excludes forgotten, superseded, retracted, invalidated, expired, and non-causal edges & cancelled hyperedges', () => {
    const active = makeTestEdge('edg_active', 'ent_sleep', 'ent_mood');
    const forgotten = makeTestEdge('edg_forgotten', 'ent_sleep', 'ent_leak_forgotten', {
      forgottenAt: '2026-12-08T00:00:00.000Z',
    });
    const superseded = makeTestEdge('edg_superseded', 'ent_sleep', 'ent_leak_superseded', {
      temporal: { ...TEST_TEMPORAL, supersededAt: '2026-12-08T00:00:00.000Z' },
    });
    const retracted = makeTestEdge('edg_retracted', 'ent_sleep', 'ent_leak_retracted', {
      retractedAt: '2026-12-08T00:00:00.000Z',
    });
    const invalidated = makeTestEdge('edg_invalidated', 'ent_sleep', 'ent_leak_invalidated', {
      invalidatedAt: '2026-12-08T00:00:00.000Z',
    });
    const quarantined = makeTestEdge('edg_quarantined', 'ent_sleep', 'ent_leak_quarantined', {
      epistemicState: 'quarantined',
    });
    const expired = makeTestEdge('edg_expired', 'ent_sleep', 'ent_leak_expired', {
      temporal: { ...TEST_TEMPORAL, validTo: '2026-12-01T00:00:00.000Z' },
    });
    const nonCausal = makeTestEdge('edg_semantic', 'ent_sleep', 'ent_leak_semantic', {
      views: ['semantic'],
    });
    const temporalOnly = makeTestEdge('edg_temporal', 'ent_sleep', 'ent_energy', {
      views: ['temporal'],
    });

    const activeHyper = makeTestHyperedge('hyp_active', 'ent_sleep', 'ent_walk_biscuit');
    const cancelledHyper = makeTestHyperedge('hyp_cancel', 'ent_sleep', 'ent_leak_hyper_cancel', {
      lifecycle: 'cancelled',
    });
    const forgottenHyper = makeTestHyperedge('hyp_forget', 'ent_sleep', 'ent_leak_hyper_forget', {
      forgottenAt: '2026-12-07T00:00:00.000Z',
    });

    const nowMs = Date.parse(NOW_ISO);
    expect(isActiveCausalEdge(active, nowMs)).toBe(true);
    expect(isActiveCausalEdge(forgotten, nowMs)).toBe(false);
    expect(isActiveCausalEdge(retracted, nowMs)).toBe(false);
    expect(isActiveCausalEdge(invalidated, nowMs)).toBe(false);

    const sim = simulateCounterfactual({
      sourceEntityId: 'ent_sleep',
      delta: 0.7,
      edges: [
        active,
        forgotten,
        superseded,
        retracted,
        invalidated,
        quarantined,
        expired,
        nonCausal,
        temporalOnly,
      ],
      hyperedges: [activeHyper, cancelledHyper, forgottenHyper],
      nowIso: NOW_ISO,
      env: ON,
    });

    const targets = sim.effects.map((e) => e.entityId);
    expect(targets).toEqual(expect.arrayContaining(['ent_mood', 'ent_energy', 'ent_walk_biscuit']));
    expect(targets.some((id) => id.startsWith('ent_leak_'))).toBe(false);
    expect(sim.excludedEdgeCount).toBe(7);
    expect(sim.excludedHyperedgeCount).toBe(2);
  });
});
