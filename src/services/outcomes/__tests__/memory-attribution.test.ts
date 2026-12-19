import { beforeEach, describe, expect, it } from 'vitest';
import { getOutcomeMemoryAttributionEngine } from '../memory-attribution.js';

describe('OutcomeMemoryAttributionEngine', () => {
  beforeEach(() => {
    getOutcomeMemoryAttributionEngine().reset();
  });

  it('boosts helpful memories and dampens unhelpful or retracted memories', () => {
    const engine = getOutcomeMemoryAttributionEngine();
    const t0 = 1_700_000_000_000;

    engine.recordOutcome({
      outcomeId: 'o1',
      memoryIds: ['mem-good'],
      valence: 'helpful',
      observedAtMs: t0,
    });
    engine.recordOutcome({
      outcomeId: 'o2',
      memoryIds: ['mem-bad'],
      valence: 'retracted',
      observedAtMs: t0,
    });

    const wGood = engine.getWeight('mem-good', t0);
    const wNeutral = engine.getWeight('mem-unseen', t0);
    const wBad = engine.getWeight('mem-bad', t0);

    expect(wGood).toBeGreaterThan(wNeutral);
    expect(wNeutral).toBe(1.0);
    expect(wBad).toBeLessThan(0.6);

    const ranked = engine.rerankMemories(
      [
        { memoryId: 'mem-bad', baseScore: 0.9 },
        { memoryId: 'mem-good', baseScore: 0.7 },
      ],
      t0
    );
    expect(ranked[0].memoryId).toBe('mem-good');
    expect(ranked[0].adjustedScore).toBeGreaterThan(ranked[1].adjustedScore);
  });

  it('decays stale attribution weights smoothly back toward neutral over 30-day half-life', () => {
    const engine = getOutcomeMemoryAttributionEngine();
    const t0 = 1_700_000_000_000;
    const sixtyDaysMs = 60 * 24 * 60 * 60 * 1000;

    engine.recordOutcome({
      outcomeId: 'o3',
      memoryIds: ['mem-old'],
      valence: 'helpful',
      observedAtMs: t0,
    });

    const fresh = engine.getWeight('mem-old', t0);
    const aged = engine.getWeight('mem-old', t0 + sixtyDaysMs);
    expect(fresh).toBeGreaterThan(aged);
    expect(aged).toBeGreaterThan(1.0);
    expect(engine.getSummary(t0).trackedMemories).toBe(1);
  });
});
