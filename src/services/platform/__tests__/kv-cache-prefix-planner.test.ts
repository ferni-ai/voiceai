import { describe, expect, it } from 'vitest';

import {
  planKvCachePrefixes,
  type KvCachePlannerPolicy,
  type PromptSegment,
} from '../kv-cache-prefix-planner.js';

const BASE_POLICY: KvCachePlannerPolicy = {
  targetHitRate: 0.85,
  cachedTokenDiscount: 0.75,
  maxTurnDeltaTokens: 500,
};

describe('kv-cache-prefix-planner', () => {
  it('achieves >85% hit rate and deterministic prefix hashes for stable prompts', () => {
    const segments: PromptSegment[] = [
      { id: 'sys', tier: 'static_system', content: 'System prompt', tokenCount: 2000 },
      { id: 'user', tier: 'user_profile', content: 'User memory snapshot', tokenCount: 1600 },
      { id: 'turn', tier: 'turn_delta', content: 'Latest utterance', tokenCount: 200 },
    ];
    const first = planKvCachePrefixes(segments, BASE_POLICY);
    const second = planKvCachePrefixes(segments, {
      ...BASE_POLICY,
      previousStaticHash: first.staticPrefixHash,
      previousUserHash: first.userPrefixHash,
    });
    expect(second.hitTier).toBe('full_user_prefix_hit');
    expect(second.estimatedHitRate).toBeGreaterThanOrEqual(0.9);
    expect(second.meetsTargetHitRate).toBe(true);
    expect(second.turnDeltaWithinBudget).toBe(true);
    expect(second.estimatedCostReduction).toBeGreaterThan(0.65);
  });

  it('degrades to static_prefix_hit when user profile mutates between turns', () => {
    const turn1: PromptSegment[] = [
      { id: 'sys', tier: 'static_system', content: 'Static system', tokenCount: 2000 },
      { id: 'user', tier: 'user_profile', content: 'Profile v1', tokenCount: 1500 },
      { id: 'turn', tier: 'turn_delta', content: 'Turn 1', tokenCount: 200 },
    ];
    const r1 = planKvCachePrefixes(turn1, BASE_POLICY);
    const turn2: PromptSegment[] = [
      { id: 'sys', tier: 'static_system', content: 'Static system', tokenCount: 2000 },
      { id: 'user', tier: 'user_profile', content: 'Profile v2', tokenCount: 1500 },
      { id: 'turn', tier: 'turn_delta', content: 'Turn 2', tokenCount: 200 },
    ];
    const r2 = planKvCachePrefixes(turn2, {
      ...BASE_POLICY,
      previousStaticHash: r1.staticPrefixHash,
      previousUserHash: r1.userPrefixHash,
    });
    expect(r2.hitTier).toBe('static_prefix_hit');
    expect(r2.cachedTokens).toBe(2000);
    expect(r2.meetsTargetHitRate).toBe(false);
  });

  it('flags cache-busting timestamps and UUIDs inside cached prefixes', () => {
    const segments: PromptSegment[] = [
      {
        id: 'sys',
        tier: 'static_system',
        content: 'Current time: 2026-12-19T14:55:00Z trace=550e8400-e29b-41d4-a716-446655440000',
        tokenCount: 3000,
      },
      { id: 'turn', tier: 'turn_delta', content: 'Now: 2026-12-19T14:55:00Z', tokenCount: 100 },
    ];
    const report = planKvCachePrefixes(segments, BASE_POLICY);
    expect(report.volatilityWarnings).toHaveLength(2);
    expect(report.meetsTargetHitRate).toBe(false);
  });

  it('reports cache_miss when static prefix hash changes', () => {
    const segments: PromptSegment[] = [
      { id: 'sys', tier: 'static_system', content: 'System v2', tokenCount: 2000 },
      { id: 'turn', tier: 'turn_delta', content: 'Hello', tokenCount: 600 },
    ];
    const report = planKvCachePrefixes(segments, {
      ...BASE_POLICY,
      previousStaticHash: 'deadbeef',
    });
    expect(report.hitTier).toBe('cache_miss');
    expect(report.cachedTokens).toBe(0);
    expect(report.turnDeltaWithinBudget).toBe(false);
  });
});
