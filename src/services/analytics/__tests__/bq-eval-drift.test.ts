import { describe, expect, it, vi } from 'vitest';

vi.mock('../../../utils/safe-logger.js', () => ({
  createLogger: () => ({ debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() }),
  getLogger: () => ({ debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() }),
}));

import { readEvalDriftFromBq } from '../bq-eval-drift.js';

describe('readEvalDriftFromBq', () => {
  it('computes latest vs 7d rolling average and flags drifted metrics', async () => {
    const runner = vi.fn(async (_sql: string, params: readonly unknown[]) => {
      expect(params).toEqual([{ name: 'windowDays', type: 'INT64', value: '30' }]);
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
