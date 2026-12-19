import { describe, expect, it } from 'vitest';
import {
  evaluateMemoryConsolidation,
  type BiTemporalMemoryRecord,
} from '../outcome-weighted-consolidation.js';

const DAY_MS = 86_400_000;
const NOW_MS = 1_800_000_000_000;

function makeRecord(overrides: Partial<BiTemporalMemoryRecord> = {}): BiTemporalMemoryRecord {
  return {
    memoryId: 'mem-1',
    factKey: 'user.coffee_preference',
    summary: 'Prefers oat milk latte in the morning',
    tier: 'episodic',
    validFromMs: NOW_MS - 5 * DAY_MS,
    validToMs: null,
    lastAccessedMs: NOW_MS - 2 * DAY_MS,
    baseHalfLifeDays: 14,
    provenanceConfidence: 0.9,
    outcomeSignals: [],
    ...overrides,
  };
}

describe('evaluateMemoryConsolidation', () => {
  it('promotes high-utility episodic memories backed by positive outcomes to semantic tier', () => {
    const report = evaluateMemoryConsolidation(
      [
        makeRecord({
          memoryId: 'mem-promote',
          outcomeSignals: ['helpful_recall', 'goal_progressed', 'action_completed'],
        }),
      ],
      NOW_MS
    );

    expect(report.promotedCount).toBe(1);
    expect(report.decisions[0]?.action).toBe('promote_semantic');
    expect(report.decisions[0]?.reasonCode).toBe('PROMOTED_HIGH_UTILITY');
    expect(report.decisions[0]?.effectiveHalfLifeDays).toBeGreaterThan(20);
  });

  it('supersedes older facts sharing the same factKey with bi-temporal validTo pointers', () => {
    const older = makeRecord({
      memoryId: 'mem-old',
      factKey: 'user.city',
      summary: 'Lives in Seattle',
      validFromMs: NOW_MS - 60 * DAY_MS,
      lastAccessedMs: NOW_MS - 2 * DAY_MS,
    });
    const newer = makeRecord({
      memoryId: 'mem-new',
      factKey: 'user.city',
      summary: 'Moved to Austin',
      validFromMs: NOW_MS - 3 * DAY_MS,
      lastAccessedMs: NOW_MS - 1 * DAY_MS,
    });

    const report = evaluateMemoryConsolidation([older, newer], NOW_MS);
    expect(report.supersededCount).toBe(1);
    expect(report.decisions[0]?.action).toBe('supersede_contradicted');
    expect(report.decisions[0]?.supersededByMemoryId).toBe('mem-new');
    expect(report.decisions[0]?.newValidToMs).toBe(newer.validFromMs);
    expect(report.decisions[1]?.action).toBe('retain_episodic');
  });

  it('immediately supersedes memories contradicted by the user', () => {
    const report = evaluateMemoryConsolidation(
      [
        makeRecord({
          memoryId: 'mem-wrong',
          outcomeSignals: ['user_contradicted'],
        }),
      ],
      NOW_MS
    );

    expect(report.supersededCount).toBe(1);
    expect(report.decisions[0]?.reasonCode).toBe('SUPERSEDED_BY_USER_CONTRADICTION');
    expect(report.decisions[0]?.newValidToMs).toBe(NOW_MS);
  });

  it('decays and archives stale ignored episodic memories', () => {
    const report = evaluateMemoryConsolidation(
      [
        makeRecord({
          memoryId: 'mem-stale',
          lastAccessedMs: NOW_MS - 45 * DAY_MS,
          baseHalfLifeDays: 10,
          provenanceConfidence: 0.6,
          outcomeSignals: ['ignored_recall', 'ignored_recall'],
        }),
      ],
      NOW_MS
    );

    expect(report.archivedCount).toBe(1);
    expect(report.decisions[0]?.action).toBe('decay_archive');
    expect(report.decisions[0]?.reasonCode).toBe('ARCHIVED_LOW_RETENTION');
  });
});
