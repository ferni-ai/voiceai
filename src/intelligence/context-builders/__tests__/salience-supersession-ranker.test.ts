import { describe, expect, it } from 'vitest';
import { rankMemoriesBySalience } from '../memory/salience-supersession-ranker.js';

const NOW = Date.parse('2026-12-21T22:00:00.000Z');
const DAYS = 86_400_000;

describe('salience-supersession-ranker', () => {
  it('preserves input order untouched when CONTEXT_SALIENCE_RANKING is off by default', () => {
    const items = [
      { id: 'old_superseded', relevance: 0.95, superseded: true, createdAt: NOW - 120 * DAYS },
      { id: 'fresh_fact', relevance: 0.8, createdAt: NOW - 1 * DAYS },
    ];
    expect(rankMemoriesBySalience(items, { nowMs: NOW, env: {} }).map((m) => m.id)).toEqual([
      'old_superseded',
      'fresh_fact',
    ]);
    expect(
      rankMemoriesBySalience(items, {
        nowMs: NOW,
        env: { CONTEXT_SALIENCE_RANKING: 'off' },
      }).map((m) => m.id)
    ).toEqual(['old_superseded', 'fresh_fact']);
  });

  it('demotes superseded/contradicted facts and promotes corroborated fresh memories when on', () => {
    const items = [
      { id: 'superseded_job', relevance: 0.95, superseded: true, createdAt: NOW - 5 * DAYS },
      { id: 'contradicted_plan', relevance: 0.9, contradicted: true, createdAt: NOW - 2 * DAYS },
      { id: 'stale_uncorroborated', relevance: 0.72, createdAt: NOW - 90 * DAYS },
      {
        id: 'fresh_corroborated',
        relevance: 0.75,
        corroborationCount: 4,
        createdAt: NOW - 1 * DAYS,
      },
    ];
    const ranked = rankMemoriesBySalience(items, {
      nowMs: NOW,
      env: { CONTEXT_SALIENCE_RANKING: 'on' },
    });
    expect(ranked[0]?.id).toBe('fresh_corroborated');
    expect(ranked[ranked.length - 1]?.id).toBe('superseded_job');
  });

  it('always pins safety/crisis memories at the top regardless of age or raw relevance', () => {
    const items = [
      { id: 'high_rel', relevance: 0.99, corroborationCount: 5, createdAt: NOW },
      {
        id: 'crisis_plan',
        relevance: 0.1,
        category: 'crisis_safety',
        createdAt: NOW - 300 * DAYS,
      },
    ];
    const ranked = rankMemoriesBySalience(items, {
      nowMs: NOW,
      env: { CONTEXT_SALIENCE_RANKING: 'on' },
    });
    expect(ranked[0]?.id).toBe('crisis_plan');
  });
});
