/**
 * Tests for 5-view MAGMA intent routing, Multi-View Personalized PageRank (PPR)
 * across all 5 views (`entity`, `causal`, `temporal`, `semantic`, `cue`),
 * multi-hop causal/cue recall superiority, edge cases, and the 200-node/600-edge
 * p95 <= 35ms latency benchmark.
 *
 * Fictional fixtures only (Sam Rivera, Mia, Biscuit, 555-0142, example.com).
 */

import { describe, expect, it } from 'vitest';
import {
  asEntityId,
  normalizeViewWeights,
  projectEdgeToSnapshot,
  projectEntityToSnapshot,
  projectHyperedgeToSnapshot,
  projectPredictionToSnapshot,
  routeRetrievalIntent,
  scoreMultiViewPpr,
  type LoadedEgoGraph,
} from '../../index.js';
import {
  makeEdge,
  makeEntity,
  makeHyperedge,
  makePrediction,
  T1_ISO,
  T2_ISO,
  T3_ISO,
} from './retrieval-test-fixtures.js';

describe('5-view MAGMA intent router', () => {
  it('routes causal, temporal, cue, entity, and semantic queries to their matching views', () => {
    const causal = routeRetrievalIntent('Why do I keep skipping Tuesday workouts?');
    expect(causal.primaryView).toBe('causal');
    expect(causal.weights.causal).toBeGreaterThan(causal.weights.entity);

    const temporal = routeRetrievalIntent('When did I last visit Austin before November?');
    expect(temporal.primaryView).toBe('temporal');
    expect(temporal.asksAboutPast).toBe(true);

    const cue = routeRetrievalIntent('Remind me next time what I promised Mia', {
      mode: 'cue_prefetch',
    });
    expect(cue.primaryView).toBe('cue');
    expect(cue.isCuePrefetch).toBe(true);

    const entity = routeRetrievalIntent('How is my sister Mia doing?', { hasSeedEntities: true });
    expect(entity.primaryView).toBe('entity');

    const semantic = routeRetrievalIntent('Feeling overwhelmed about work balance and values');
    expect(semantic.primaryView).toBe('semantic');

    const sum = Object.values(causal.weights).reduce((a, b) => a + b, 0);
    expect(sum).toBeCloseTo(1.0, 6);
  });
});

describe('Multi-view PPR scorer across all 5 views', () => {
  it('outperforms flat single-hop lookup via 2-hop causal recall and surfaces cue hyperedges + predictions', () => {
    const entities = [
      makeEntity('ent_sam', 'Sam Rivera', { importance: 0.9 }),
      makeEntity('ent_sleep', 'Sleep Deficit', { type: 'habit_pattern', domains: ['health'] }),
      makeEntity('ent_workout', 'Tuesday Workout Slip', {
        type: 'habit_pattern',
        domains: ['health'],
      }),
      makeEntity('ent_distractor', 'Coffee Mug', { type: 'artifact', domains: ['general'] }),
      makeEntity('ent_biscuit', 'Biscuit', { type: 'artifact', domains: ['people'] }),
    ].map(projectEntityToSnapshot);

    const edges = [
      // Strong 2-hop causal chain: Sam -> Sleep Deficit -> Tuesday Workout Slip
      makeEdge('edg_c1', 'ent_sam', 'ent_sleep', 'causes', {
        views: ['causal'],
        strength: 0.95,
        beliefMean: 0.95,
        claimIds: ['clm_sleep_cause'],
      }),
      makeEdge('edg_c2', 'ent_sleep', 'ent_workout', 'causes', {
        views: ['causal'],
        strength: 0.95,
        beliefMean: 0.95,
        claimIds: ['clm_workout_cause'],
      }),
      // Weak 1-hop non-causal distractor edge (only entity view)
      makeEdge('edg_flat', 'ent_sam', 'ent_distractor', 'owns', {
        views: ['entity'],
        strength: 0.35,
        beliefMean: 0.6,
        claimIds: ['clm_mug'],
      }),
    ].map(projectEdgeToSnapshot);

    const hyperedges = [
      makeHyperedge(
        'hyp_vet_cue',
        'vet_followup',
        'Ask Sam how Biscuit recovered from vet checkup',
        [
          { role: 'agent', entityId: asEntityId('ent_sam') },
          { role: 'beneficiary', entityId: asEntityId('ent_biscuit') },
        ],
        {
          cueTrigger: { kind: 'next_call', fireAt: null, firedAt: null, cancelledAt: null },
          claimIds: ['clm_vet_cue'],
        }
      ),
      makeHyperedge(
        'hyp_fired_cue',
        'old_reminder',
        'Already asked reminder',
        [{ role: 'agent', entityId: asEntityId('ent_sam') }],
        {
          cueTrigger: { kind: 'next_call', fireAt: null, firedAt: T1_ISO, cancelledAt: null },
        }
      ),
    ].map(projectHyperedgeToSnapshot);

    const predictions = [
      makePrediction('prd_slip', 'Likely workout slip after late travel', ['ent_workout'], {
        kind: 'Risk',
        confidence: 0.88,
        urgency: 0.9,
        startAt: T1_ISO,
        endAt: T3_ISO,
      }),
    ].map(projectPredictionToSnapshot);

    const ego: LoadedEgoGraph = {
      source: 'snapshot',
      asOfIso: T2_ISO,
      forgetGeneration: 1,
      seedEntityIds: [asEntityId('ent_sam')],
      hopByEntityId: new Map([
        [asEntityId('ent_sam'), 0],
        [asEntityId('ent_sleep'), 1],
        [asEntityId('ent_distractor'), 1],
        [asEntityId('ent_biscuit'), 1],
        [asEntityId('ent_workout'), 2],
      ]),
      entities,
      edges,
      hyperedges,
      predictions,
      truncatedByBudget: false,
      elapsedMs: 1,
    };

    // 1. Causal why-query: 2-hop causal node (`ent_workout`) MUST outrank 1-hop distractor (`ent_distractor`)!
    const causalIntent = routeRetrievalIntent('Why do I keep slipping on my Tuesday workout?');
    const causalRes = scoreMultiViewPpr(ego, {
      query: 'Why do I keep slipping on my Tuesday workout?',
      viewWeights: causalIntent.weights,
      seedEntityIds: [asEntityId('ent_sam')],
    });
    expect(causalRes.iterations).toBeLessThanOrEqual(15);
    expect(causalRes.matchedCueHyperedges.map((h) => h.id)).toEqual(['hyp_vet_cue']);
    expect(causalRes.activePredictions[0]?.prediction.id).toBe('prd_slip');

    const workoutItem = causalRes.rankedItems.find((i) => i.id === 'ent_workout');
    const distractorItem = causalRes.rankedItems.find((i) => i.id === 'ent_distractor');
    expect(workoutItem).toBeDefined();
    expect(distractorItem).toBeDefined();
    expect(workoutItem!.score).toBeGreaterThan(distractorItem!.score);
    expect(workoutItem!.viewContributions.causal).toBeGreaterThan(0.5);
    expect(workoutItem!.provenanceIds).toContain('clm_workout_cause');

    // 2. Compare causal weight > 0 vs causal weight = 0 (proves causal view genuinely drives causal score)
    const noCausal = scoreMultiViewPpr(ego, {
      query: '',
      viewWeights: normalizeViewWeights({ entity: 0.8, causal: 0, temporal: 0.1, semantic: 0.1, cue: 0 }),
      seedEntityIds: [asEntityId('ent_sam')],
    });
    const withCausal = scoreMultiViewPpr(ego, {
      query: '',
      viewWeights: normalizeViewWeights({ entity: 0.05, causal: 0.9, temporal: 0.02, semantic: 0.02, cue: 0.01 }),
      seedEntityIds: [asEntityId('ent_sam')],
    });
    const workoutNoCausal = noCausal.rankedItems.find((i) => i.id === 'ent_workout')!.score;
    const workoutWithCausal = withCausal.rankedItems.find((i) => i.id === 'ent_workout')!.score;
    expect(workoutWithCausal).toBeGreaterThan(workoutNoCausal * 2);

    // 3. Cue-prefetch query boosts cueTrigger-matched hyperedge & active prediction
    const cueIntent = routeRetrievalIntent('pre-call check in reminder', { mode: 'cue_prefetch' });
    const cueRes = scoreMultiViewPpr(ego, {
      query: 'pre-call check in reminder',
      viewWeights: cueIntent.weights,
      seedEntityIds: [asEntityId('ent_sam')],
    });
    const cueHyp = cueRes.rankedItems.find((i) => i.id === 'hyp_vet_cue');
    expect(cueHyp).toBeDefined();
    expect(cueHyp!.viewContributions.cue).toBeGreaterThan(0.3);
  });

  it('handles empty, single-node, and disconnected graphs deterministically', () => {
    const emptyEgo: LoadedEgoGraph = {
      source: 'snapshot',
      asOfIso: T2_ISO,
      forgetGeneration: 0,
      seedEntityIds: [],
      hopByEntityId: new Map(),
      entities: [],
      edges: [],
      hyperedges: [],
      predictions: [],
      truncatedByBudget: false,
      elapsedMs: 0,
    };
    const emptyRes = scoreMultiViewPpr(emptyEgo, {
      viewWeights: normalizeViewWeights({}),
    });
    expect(emptyRes.rankedItems).toEqual([]);
    expect(emptyRes.converged).toBe(true);

    const singleEntity = projectEntityToSnapshot(makeEntity('ent_solo', 'Sam Rivera'));
    const singleRes = scoreMultiViewPpr(
      { ...emptyEgo, entities: [singleEntity], seedEntityIds: [singleEntity.id] },
      { viewWeights: normalizeViewWeights({}) }
    );
    expect(singleRes.rankedItems).toHaveLength(1);
    expect(singleRes.rankedItems[0].score).toBeCloseTo(1.0, 5);

    // Disconnected components + dangling nodes
    const e1 = projectEntityToSnapshot(makeEntity('ent_a', 'Sam Rivera'));
    const e2 = projectEntityToSnapshot(makeEntity('ent_b', 'Mia'));
    const e3 = projectEntityToSnapshot(makeEntity('ent_island', 'Isolated Node'));
    const disRes = scoreMultiViewPpr(
      {
        ...emptyEgo,
        entities: [e1, e2, e3],
        edges: [projectEdgeToSnapshot(makeEdge('edg_ab', 'ent_a', 'ent_b', 'friend_of'))],
        seedEntityIds: [e1.id],
      },
      { viewWeights: normalizeViewWeights({}) }
    );
    const totalScore = disRes.rankedItems.reduce((acc, item) => acc + item.score, 0);
    expect(totalScore).toBeCloseTo(1.0, 4);
  });
});

describe('200-node / 600-edge / 200-hyperedge PPR latency benchmark', () => {
  it('completes multi-view PPR well under p95 <= 35ms', () => {
    const entities = Array.from({ length: 200 }, (_, i) =>
      projectEntityToSnapshot(makeEntity(`ent_n_${i}`, `Node ${i}`, { importance: 0.5 + (i % 5) * 0.1 }))
    );
    const viewsCycle: ReadonlyArray<readonly ('entity' | 'causal' | 'temporal' | 'semantic' | 'volitional')[]> = [
      ['entity'], ['causal', 'entity'], ['temporal', 'entity'], ['semantic'], ['volitional', 'entity'],
    ];
    const edges = Array.from({ length: 600 }, (_, i) =>
      projectEdgeToSnapshot(
        makeEdge(`edg_b_${i}`, `ent_n_${i % 200}`, `ent_n_${(i * 7 + 13) % 200}`, 'causes', {
          views: viewsCycle[i % viewsCycle.length],
          strength: 0.4 + (i % 6) * 0.1,
        })
      )
    );
    const hyperedges = Array.from({ length: 200 }, (_, i) =>
      projectHyperedgeToSnapshot(
        makeHyperedge(
          `hyp_b_${i}`, `event_${i}`, `Event summary ${i}`,
          [
            { role: 'agent', entityId: asEntityId(`ent_n_${i % 200}`) },
            { role: 'outcome', entityId: asEntityId(`ent_n_${(i + 3) % 200}`) },
          ],
          i % 10 === 0 ? { cueTrigger: { kind: 'next_call', fireAt: null, firedAt: null, cancelledAt: null } } : {}
        )
      )
    );
    const predictions = Array.from({ length: 20 }, (_, i) =>
      projectPredictionToSnapshot(makePrediction(`prd_b_${i}`, `Forecast ${i}`, [`ent_n_${i}`]))
    );
    const ego: LoadedEgoGraph = {
      source: 'snapshot', asOfIso: T2_ISO, forgetGeneration: 1,
      seedEntityIds: [asEntityId('ent_n_0'), asEntityId('ent_n_1'), asEntityId('ent_n_2')],
      hopByEntityId: new Map(entities.map((e, i) => [e.id, i < 3 ? 0 : i < 60 ? 1 : 2])),
      entities, edges, hyperedges, predictions, truncatedByBudget: false, elapsedMs: 1,
    };

    const weights = routeRetrievalIntent('Why did my energy drop last week before the trip?').weights;
    scoreMultiViewPpr(ego, { query: 'energy drop last week', viewWeights: weights });

    const samples: number[] = [];
    for (let run = 0; run < 50; run++) {
      const t0 = performance.now();
      const res = scoreMultiViewPpr(ego, { query: 'energy drop last week', viewWeights: weights, maxIterations: 12 });
      samples.push(performance.now() - t0);
      expect(res.nodeCount).toBe(400);
      expect(res.iterations).toBeLessThanOrEqual(12);
    }

    samples.sort((a, b) => a - b);
    const p95 = samples[Math.floor(samples.length * 0.95)];
    expect(p95).toBeLessThanOrEqual(35);
  });
});
