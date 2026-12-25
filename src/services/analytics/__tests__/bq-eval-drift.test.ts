import { describe, expect, it, vi } from 'vitest';

vi.mock('../../../utils/safe-logger.js', () => ({
  createLogger: () => ({ debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() }),
  getLogger: () => ({ debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() }),
}));

import { readEvalDriftFromBq } from '../bq-eval-drift.js';

describe('readEvalDriftFromBq', () => {
  it('computes latest vs 7d rolling average and flags drifted metrics', async () => {
    const runner = vi.fn(async (_sql: string, params: readonly unknown[]) => {
      expect(params).toEqual([
        { name: 'windowDays', type: 'INT64', value: '30' },
        { name: 'livePrefix', type: 'STRING', value: 'live-' },
      ]);
      return [
        [
          'crisis_classifier',
          'crisis_recall',
          '0.92',
          '0.97',
          'gate-20261212-a1b2c3',
          '2026-12-12 09:20:00+00',
        ],
        [
          'tool_retrieval',
          'tool_recall_at_5',
          '0.89',
          '0.885',
          'gate-20261212-a1b2c3',
          '2026-12-12 09:20:00+00',
        ],
        ['recall', 'recall_hit', '0.84', null, 'gate-20261211-00ff11', '2026-12-11 09:20:00+00'],
      ];
    });

    const summary = await readEvalDriftFromBq(runner);
    expect(summary).toEqual({
      source: 'bigquery',
      latestRunId: 'gate-20261212-a1b2c3',
      latestTs: '2026-12-12 09:20:00+00',
      driftedCount: 1,
      metrics: [
        {
          scenario: 'crisis_classifier',
          metric: 'crisis_recall',
          latestValue: 0.92,
          rolling7dAvg: 0.97,
          delta: -0.05,
          drifted: true,
        },
        {
          scenario: 'tool_retrieval',
          metric: 'tool_recall_at_5',
          latestValue: 0.89,
          rolling7dAvg: 0.885,
          delta: 0.005,
          drifted: false,
        },
        {
          scenario: 'recall',
          metric: 'recall_hit',
          latestValue: 0.84,
          rolling7dAvg: null,
          delta: null,
          drifted: false,
        },
      ],
    });
  });

  it('compares live days as one averaged prod run each, never one turn and never dev', async () => {
    let sql = '';
    await readEvalDriftFromBq(async (q) => {
      sql = q.replace(/\s+/g, ' ');
      return [];
    });
    // BigQuery runs the roll-up, so this pins the query shape: bench rows pass through as they
    // are, and live rows from prod only are averaged per (run, scenario, metric).
    expect(sql).toContain(
      "SELECT MAX(event_ts) AS event_ts, run_id, scenario, metric, AVG(value) AS value FROM scored WHERE STARTS_WITH(run_id, @livePrefix) AND env = 'prod' GROUP BY run_id, scenario, metric"
    );
    expect(sql).toContain("WHERE NOT STARTS_WITH(IFNULL(run_id, ''), @livePrefix) UNION ALL");
    expect(sql).toContain(
      'ROW_NUMBER() OVER (PARTITION BY scenario, metric ORDER BY event_ts DESC)'
    );
    expect(sql).toContain('FROM ranked WHERE rn = 1');
  });

  it('keeps the bench run as latestRunId when a newer live day is in the rows', async () => {
    const summary = await readEvalDriftFromBq(async () => [
      // A live day's 20 turns average 0.85 against a 0.85 baseline of earlier live days.
      [
        'ferni',
        'live_turn_quality_score',
        '0.85',
        '0.85',
        'live-20261223-e466ed1',
        '2026-12-23 11:00:00+00',
      ],
      [
        'crisis_classifier',
        'crisis_recall',
        '0.97',
        '0.97',
        'gate-20261222-a1b2c3',
        '2026-12-22 09:20:00+00',
      ],
    ]);
    expect(summary?.latestRunId).toBe('gate-20261222-a1b2c3');
    expect(summary?.latestTs).toBe('2026-12-22 09:20:00+00');
    expect(summary?.driftedCount).toBe(0);
    expect(summary?.metrics[0]).toEqual({
      scenario: 'ferni',
      metric: 'live_turn_quality_score',
      latestValue: 0.85,
      rolling7dAvg: 0.85,
      delta: 0,
      drifted: false,
    });
  });

  it('returns honest null on empty rows, query errors, or without runner in tests', async () => {
    expect(await readEvalDriftFromBq(async () => [])).toBeNull();
    expect(
      await readEvalDriftFromBq(async () => {
        throw new Error('bq unavailable');
      })
    ).toBeNull();
    expect(await readEvalDriftFromBq()).toBeNull();
  });
});
