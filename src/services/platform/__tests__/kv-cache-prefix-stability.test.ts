import { describe, expect, it } from 'vitest';
import {
  evaluateKvCachePrefixStability,
  type PromptSectionSnapshot,
} from '../kv-cache-prefix-stability.js';

describe('evaluateKvCachePrefixStability', () => {
  const baseStatic: PromptSectionSnapshot = {
    id: 'persona-core',
    tier: 'static_system',
    tokenCount: 1600,
    content: 'You are Ferni, a warm and grounded companion.',
  };

  const baseProfile: PromptSectionSnapshot = {
    id: 'user-profile',
    tier: 'user_profile',
    tokenCount: 600,
    content: 'User prefers concise morning check-ins.',
  };

  it('reports optimal status when static and profile prefixes are unchanged above 85%', () => {
    const prev: PromptSectionSnapshot[] = [
      baseStatic,
      baseProfile,
      { id: 'turn-context', tier: 'turn_delta', tokenCount: 200, content: 'Turn A utterance' },
    ];
    const curr: PromptSectionSnapshot[] = [
      baseStatic,
      baseProfile,
      { id: 'turn-context', tier: 'turn_delta', tokenCount: 200, content: 'Turn B utterance' },
    ];

    const report = evaluateKvCachePrefixStability(prev, curr);
    expect(report.status).toBe('optimal');
    expect(report.eligibleForContextCache).toBe(true);
    expect(report.stablePrefixTokens).toBe(2200);
    expect(report.estimatedCacheHitRatio).toBeGreaterThanOrEqual(0.85);
    expect(report.findings).toHaveLength(0);
  });

  it('flags cache_busted when an early static section mutates with a volatile timestamp', () => {
    const prev: PromptSectionSnapshot[] = [
      {
        ...baseStatic,
        content: 'System prompt generated at 2026-12-19T10:00:00Z',
      },
      baseProfile,
    ];
    const curr: PromptSectionSnapshot[] = [
      {
        ...baseStatic,
        content: 'System prompt generated at 2026-12-19T10:01:00Z',
      },
      baseProfile,
    ];

    const report = evaluateKvCachePrefixStability(prev, curr);
    expect(report.status).toBe('cache_busted');
    expect(report.stablePrefixTokens).toBe(0);
    expect(report.findings.some((f) => f.reason === 'dynamic_marker_in_static')).toBe(true);
    expect(report.findings.some((f) => f.reason === 'mutated_in_prefix')).toBe(true);
  });

  it('detects tier order inversion and produces canonical recommendedOrder', () => {
    const turnDelta: PromptSectionSnapshot = {
      id: 'recent-utterance',
      tier: 'turn_delta',
      tokenCount: 150,
      content: 'How is my calendar?',
    };
    const prev: PromptSectionSnapshot[] = [baseStatic, turnDelta, baseProfile];
    const curr: PromptSectionSnapshot[] = [
      baseStatic,
      { ...turnDelta, content: 'What about tomorrow?' },
      baseProfile,
    ];

    const report = evaluateKvCachePrefixStability(prev, curr);
    expect(report.findings.some((f) => f.reason === 'tier_order_inversion')).toBe(true);
    expect(report.recommendedOrder).toEqual(['persona-core', 'user-profile', 'recent-utterance']);
  });
});
