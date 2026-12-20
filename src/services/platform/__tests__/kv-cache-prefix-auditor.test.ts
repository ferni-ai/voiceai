/**
 * Tests for KV-Cache-First Prefix Stability & Hit-Rate Auditor
 */

import { describe, it, expect } from 'vitest';
import { auditKvCachePrefixStability } from '../kv-cache-prefix-auditor.js';

const STATIC_PREFIX = 'You are Ferni, a warm human companion. '.repeat(60);
const PROFILE_PREFIX = 'User profile: lives in Denver, loves trail running and jazz. '.repeat(25);

describe('auditKvCachePrefixStability', () => {
  it('reports optimal >85% hit rate when static and user prefixes stay byte-stable', () => {
    const report = auditKvCachePrefixStability({
      sessionId: 'kv-optimal',
      turns: [
        {
          turnIndex: 0,
          staticSystemPrefix: STATIC_PREFIX,
          userProfilePrefix: PROFILE_PREFIX,
          perTurnDelta: 'Turn 0: How was your morning run?',
        },
        {
          turnIndex: 1,
          staticSystemPrefix: STATIC_PREFIX,
          userProfilePrefix: PROFILE_PREFIX,
          perTurnDelta: 'Turn 1: Six miles in the foothills.',
        },
        {
          turnIndex: 2,
          staticSystemPrefix: STATIC_PREFIX,
          userProfilePrefix: PROFILE_PREFIX,
          perTurnDelta: 'Turn 2: Legs feel great today.',
        },
      ],
    });

    expect(report.status).toBe('optimal');
    expect(report.overallHitRate).toBeGreaterThan(0.9);
    expect(report.prefixStabilityRate).toBe(1);
    expect(report.violations).toHaveLength(0);
    expect(report.estimatedSavedTokens).toBeGreaterThan(1500);
  });

  it('flags cache thrashing when static prefix mutates across turns', () => {
    const report = auditKvCachePrefixStability({
      sessionId: 'kv-thrash',
      turns: [
        {
          turnIndex: 0,
          staticSystemPrefix: `MODE=A ${STATIC_PREFIX}`,
          userProfilePrefix: PROFILE_PREFIX,
          perTurnDelta: 'Hi',
        },
        {
          turnIndex: 1,
          staticSystemPrefix: `MODE=B ${STATIC_PREFIX}`,
          userProfilePrefix: PROFILE_PREFIX,
          perTurnDelta: 'Hello',
        },
      ],
    });

    expect(report.status).toBe('cache_thrashing');
    expect(report.overallHitRate).toBeLessThan(0.1);
    expect(report.violations.some((v) => v.kind === 'prefix_mutated')).toBe(true);
  });

  it('detects volatile ISO timestamps and UUIDs inside cacheable prefixes', () => {
    const report = auditKvCachePrefixStability({
      sessionId: 'kv-volatile',
      turns: [
        {
          turnIndex: 0,
          staticSystemPrefix: `${STATIC_PREFIX} Current time: 2026-12-20T07:30:00Z`,
          userProfilePrefix: `${PROFILE_PREFIX} req=123e4567-e89b-12d3-a456-426614174000`,
          perTurnDelta: 'Short turn',
        },
      ],
    });

    const kinds = report.violations.map((v) => v.kind);
    expect(kinds).toContain('volatile_timestamp_in_prefix');
    expect(kinds).toContain('volatile_uuid_in_prefix');
    expect(report.status).toBe('cache_thrashing');
  });

  it('flags delta_bloated when per-turn delta dominates prompt size despite stable prefix', () => {
    const report = auditKvCachePrefixStability({
      sessionId: 'kv-bloated',
      targetHitRate: 0.4,
      maxDeltaShare: 0.25,
      turns: [
        {
          turnIndex: 0,
          staticSystemPrefix: STATIC_PREFIX,
          userProfilePrefix: PROFILE_PREFIX,
          perTurnDelta: 'huge uncompacted transcript '.repeat(120),
        },
        {
          turnIndex: 1,
          staticSystemPrefix: STATIC_PREFIX,
          userProfilePrefix: PROFILE_PREFIX,
          perTurnDelta: 'huge uncompacted transcript '.repeat(120),
        },
      ],
    });

    expect(report.status).toBe('delta_bloated');
    expect(report.averageDeltaShare).toBeGreaterThan(0.25);
  });
});
