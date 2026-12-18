import { afterEach, describe, expect, it } from 'vitest';
import { loadFrontierMemoryBoosts } from '../../intelligence/frontier-memory-reranker.js';
import { cadenceHold, engagementLevel } from '../outreach-cadence.js';

describe('Wire 2 — Live Memory Reranking & Causal Outreach Restraint', () => {
  afterEach(() => {
    delete process.env.FRONTIER_LIVE_MEMORY_OUTREACH;
  });

  it('keeps cadenceHold byte-identical when FRONTIER_LIVE_MEMORY_OUTREACH is off', () => {
    const now = Date.now();
    // Exact bogle_users doc shape passed by automated-scheduler.ts
    const fatiguedDoc = {
      lastContact: new Date(now - 12 * 86_400_000).toISOString(),
      lastOutreachDate: new Date(now - 5 * 86_400_000).toISOString(),
      outreachUnanswered: 2,
      totalConversations: 4,
    };
    const level = engagementLevel(fatiguedDoc, now);
    expect(level).toBe('low');
    expect(cadenceHold(fatiguedDoc, level, now, {})).toBeNull();
  });

  it('holds back proactive outreach on real bogle_users fatigue signals while allowing active engaged users', () => {
    const env = { FRONTIER_LIVE_MEMORY_OUTREACH: 'on' };
    const now = Date.now();
    // Exact production bogle_users document shapes (no synthetic stress/energy fields)
    const fatiguedDoc = {
      lastContact: new Date(now - 12 * 86_400_000).toISOString(),
      lastOutreachDate: new Date(now - 5 * 86_400_000).toISOString(),
      outreachUnanswered: 2,
      totalConversations: 4,
    };
    const engagedDoc = {
      lastContact: new Date(now - 1 * 86_400_000).toISOString(),
      lastOutreachDate: new Date(now - 3 * 86_400_000).toISOString(),
      outreachUnanswered: 0,
      totalConversations: 18,
    };

    expect(cadenceHold(fatiguedDoc, engagementLevel(fatiguedDoc, now), now, env)).toBe(
      'Causal restraint hold (unanswered/disengagement fatigue)'
    );
    expect(cadenceHold(engagedDoc, engagementLevel(engagedDoc, now), now, env)).toBeNull();
  });

  it('seeds spreading activation with real memory IDs so 2-hop memory_links activate', async () => {
    const links = [
      { id: 'e1', sourceMemoryId: 'mem-surfaced-1', targetMemoryId: 'mem-bridge', strength: 0.9 },
      {
        id: 'e2',
        sourceMemoryId: 'mem-bridge',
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

    expect(
      await loadFrontierMemoryBoosts(async () => links, ['mem-surfaced-1'], memories)
    ).toBeNull();

    process.env.FRONTIER_LIVE_MEMORY_OUTREACH = 'on';
    const boosts = await loadFrontierMemoryBoosts(async () => links, ['mem-surfaced-1'], memories);
    const routineBoost = boosts?.get('mem-routine') ?? 1;
    const activatedBoost = boosts?.get('mem-2hop-milestone') ?? 1;
    expect(activatedBoost).toBeGreaterThan(routineBoost);
    expect(activatedBoost).toBeLessThanOrEqual(1.65);
  });
});
