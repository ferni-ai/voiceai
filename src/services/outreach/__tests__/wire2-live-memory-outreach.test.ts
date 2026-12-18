import { afterEach, describe, expect, it } from 'vitest';
import { loadFrontierMemoryBoosts } from '../../intelligence/frontier-memory-reranker.js';
import { cadenceHold } from '../outreach-cadence.js';

describe('Wire 2 — Live Memory Reranking & Causal Outreach Restraint', () => {
  afterEach(() => {
    delete process.env.FRONTIER_LIVE_MEMORY_OUTREACH;
  });

  it('keeps cadenceHold byte-identical when FRONTIER_LIVE_MEMORY_OUTREACH is off', () => {
    const overloadedUser = {
      recentStress: 0.92,
      recentCognitiveLoad: 0.9,
      recentEnergy: 0.15,
      outreachUnanswered: 2,
      lastOutreachDate: new Date(Date.now() - 5 * 86_400_000).toISOString(),
    };
    expect(cadenceHold(overloadedUser, 'medium', Date.now(), {})).toBeNull();
  });

  it('holds back proactive outreach for overloaded/fatigued users while allowing rested engaged users', () => {
    const env = { FRONTIER_LIVE_MEMORY_OUTREACH: 'on' };
    const now = Date.now();
    const overloadedUser = {
      recentStress: 0.92,
      recentCognitiveLoad: 0.9,
      recentEnergy: 0.15,
      outreachUnanswered: 2,
      lastOutreachDate: new Date(now - 5 * 86_400_000).toISOString(),
    };
    const restedUser = {
      recentStress: 0.2,
      recentCognitiveLoad: 0.25,
      recentEnergy: 0.85,
      outreachUnanswered: 0,
      lastOutreachDate: new Date(now - 5 * 86_400_000).toISOString(),
    };

    expect(cadenceHold(overloadedUser, 'medium', now, env)).toBe(
      'Causal restraint hold (overload/fatigue)'
    );
    expect(cadenceHold(restedUser, 'high', now, env)).toBeNull();
  });

  it('boosts multi-hop spreading-activated and high-surprise memories over unlinked routine ones', async () => {
    const links = [
      { id: 'e1', sourceMemoryId: 'seed-topic', targetMemoryId: 'bridge-node', strength: 0.9 },
      {
        id: 'e2',
        sourceMemoryId: 'bridge-node',
        targetMemoryId: 'mem-2hop-milestone',
        strength: 0.9,
      },
    ];
    const memories = [
      {
        item: { id: 'mem-routine' },
        connectionStrength: 'moderate' as const,
        connectionType: 'topic_match',
      },
      {
        item: { id: 'mem-2hop-milestone' },
        connectionStrength: 'moderate' as const,
        connectionType: 'milestone',
      },
    ];

    expect(await loadFrontierMemoryBoosts(async () => links, ['seed-topic'], memories)).toBeNull();

    process.env.FRONTIER_LIVE_MEMORY_OUTREACH = 'on';
    const boosts = await loadFrontierMemoryBoosts(async () => links, ['seed-topic'], memories);
    const routineBoost = boosts?.get('mem-routine') ?? 1;
    const activatedBoost = boosts?.get('mem-2hop-milestone') ?? 1;
    expect(activatedBoost).toBeGreaterThan(routineBoost);
    expect(activatedBoost).toBeLessThanOrEqual(1.65);
  });
});
