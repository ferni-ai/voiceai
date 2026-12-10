/**
 * Latency benchmark for bounded 5-view HippoRAG 2 Personalized PageRank
 * on a 200-entity / 600-edge / 200-hyperedge graph (400 PPR nodes), asserting `p95 <= 35ms`.
 *
 * Fictional fixtures only.
 */

import { describe, expect, it } from 'vitest';
import {
  asEntityId,
  projectEdgeToSnapshot,
  projectEntityToSnapshot,
  projectHyperedgeToSnapshot,
  projectPredictionToSnapshot,
  routeRetrievalIntent,
  scoreMultiViewPpr,
  type LoadedEgoGraph,
} from '../../index.js';
import type { GraphView } from '../../domain/relationship.js';
import {
  T2_ISO,
  makeEdge,
  makeEntity,
  makeHyperedge,
  makePrediction,
} from './retrieval-test-fixtures.js';

describe('200-node / 600-edge / 200-hyperedge PPR latency benchmark', () => {
  it('completes multi-view PPR well under p95 <= 35ms', () => {
    const entities = Array.from({ length: 200 }, (_, i) =>
      projectEntityToSnapshot(
        makeEntity(`ent_n_${i}`, `Node ${i}`, { importance: 0.5 + (i % 5) * 0.1 })
      )
    );
    const viewsCycle: ReadonlyArray<readonly GraphView[]> = [
      ['entity'],
      ['causal', 'entity'],
      ['temporal', 'entity'],
      ['semantic'],
      ['volitional', 'entity'],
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
          `hyp_b_${i}`,
          `event_${i}`,
          `Event summary ${i}`,
          [
            { role: 'agent', entityId: asEntityId(`ent_n_${i % 200}`) },
            { role: 'outcome', entityId: asEntityId(`ent_n_${(i + 3) % 200}`) },
          ],
          i % 10 === 0
            ? { cueTrigger: { kind: 'next_call', fireAt: null, firedAt: null, cancelledAt: null } }
            : {}
        )
      )
    );
    const predictions = Array.from({ length: 20 }, (_, i) =>
      projectPredictionToSnapshot(makePrediction(`prd_b_${i}`, `Forecast ${i}`, [`ent_n_${i}`]))
    );
    const ego: LoadedEgoGraph = {
      source: 'snapshot',
      asOfIso: T2_ISO,
      forgetGeneration: 1,
      seedEntityIds: [asEntityId('ent_n_0'), asEntityId('ent_n_1'), asEntityId('ent_n_2')],
      hopByEntityId: new Map(entities.map((e, i) => [e.id, i < 3 ? 0 : i < 60 ? 1 : 2])),
      entities,
      edges,
      hyperedges,
      predictions,
      truncatedByBudget: false,
      elapsedMs: 1,
    };

    const { weights } = routeRetrievalIntent('Why did my energy drop last week before the trip?');
    scoreMultiViewPpr(ego, { query: 'energy drop last week', viewWeights: weights });

    const samples: number[] = [];
    for (let run = 0; run < 50; run++) {
      const t0 = performance.now();
      const res = scoreMultiViewPpr(ego, {
        query: 'energy drop last week',
        viewWeights: weights,
        maxIterations: 12,
      });
      samples.push(performance.now() - t0);
      expect(res.nodeCount).toBe(400);
      expect(res.iterations).toBeLessThanOrEqual(12);
    }

    samples.sort((a, b) => a - b);
    const p95 = samples[Math.floor(samples.length * 0.95)];
    expect(p95).toBeLessThanOrEqual(35);
  });
});
