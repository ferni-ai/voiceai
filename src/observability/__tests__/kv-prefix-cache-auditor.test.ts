import { describe, expect, it } from 'vitest';
import { auditKvPrefixCacheStability } from '../kv-prefix-cache-auditor.js';

describe('auditKvPrefixCacheStability', () => {
  it('marks strictly prefix-stable turns with compact deltas as cache_optimal', () => {
    const staticPrefix = 'SYSTEM_RULES: '.repeat(120);
    const userProfilePrefix = 'USER_PROFILE: Seth prefers concise morning summaries. '.repeat(20);

    const report = auditKvPrefixCacheStability([
      { turnIndex: 1, staticPrefix, userProfilePrefix, turnDelta: 'User: Good morning!' },
      { turnIndex: 2, staticPrefix, userProfilePrefix, turnDelta: 'User: How is the weather?' },
      { turnIndex: 3, staticPrefix, userProfilePrefix, turnDelta: 'User: Book dinner at 7pm.' },
    ]);

    expect(report.status).toBe('cache_optimal');
    expect(report.estimatedCacheHitRate).toBeGreaterThanOrEqual(0.85);
    expect(report.prefixMutationCount).toBe(0);
    expect(report.volatilePatternCount).toBe(0);
    expect(report.estimatedWastedTokens).toBe(0);
  });

  it('flags ISO timestamps and UUIDs inside the cacheable prefix as cache_busted', () => {
    const base = 'SYSTEM_INSTRUCTIONS '.repeat(50);
    const report = auditKvPrefixCacheStability([
      {
        turnIndex: 1,
        staticPrefix: `${base} now=2026-12-20T05:10:00Z req=550e8400-e29b-41d4-a716-446655440000`,
        turnDelta: 'Hi',
      },
      {
        turnIndex: 2,
        staticPrefix: `${base} now=2026-12-20T05:11:00Z req=660e8400-e29b-41d4-a716-446655440001`,
        turnDelta: 'Next turn',
      },
    ]);

    expect(report.status).toBe('cache_busted');
    expect(report.volatilePatternCount).toBe(4);
    expect(report.findings.map((f) => f.code)).toEqual(
      expect.arrayContaining(['VOLATILE_TIMESTAMP_IN_PREFIX', 'VOLATILE_UUID_IN_PREFIX'])
    );
  });

  it('reports prefix_drift when minor late-prefix mutations still keep hit rate moderate', () => {
    const staticPrefix = 'CORE_PERSONA_INSTRUCTIONS_BLOCK '.repeat(80);
    const report = auditKvPrefixCacheStability([
      {
        turnIndex: 1,
        staticPrefix,
        userProfilePrefix: 'Profile note: likes jazz.',
        turnDelta: 'Play something mellow.',
      },
      {
        turnIndex: 2,
        staticPrefix,
        userProfilePrefix: 'Profile note: likes jazz and lo-fi.',
        turnDelta: 'Make it quieter.',
      },
    ]);

    expect(report.status).toBe('prefix_drift');
    expect(report.prefixMutationCount).toBe(1);
    expect(report.estimatedWastedTokens).toBeGreaterThan(0);
    expect(report.findings.map((f) => f.code)).toContain('CACHEABLE_PREFIX_MUTATED');
  });

  it('flags turn counters injected into staticPrefix and estimates wasted tokens', () => {
    const body = 'INSTRUCTION_LINE '.repeat(60);
    const report = auditKvPrefixCacheStability([
      { turnIndex: 1, staticPrefix: `turn_index: 1\n${body}`, turnDelta: 'Hello' },
      { turnIndex: 2, staticPrefix: `turn_index: 2\n${body}`, turnDelta: 'Again' },
    ]);

    expect(report.status).toBe('cache_busted');
    expect(report.estimatedCacheHitRate).toBeLessThan(0.1);
    expect(report.estimatedWastedTokens).toBeGreaterThan(200);
    expect(report.findings.map((f) => f.code)).toContain('VOLATILE_TURN_COUNTER_IN_PREFIX');
  });
});
