import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  readConversationCountsFromBq,
  readFinOpsSummaryFromBq,
  readHandoffSummaryFromBq,
  readVoiceAgentOpsMetricsFromBq,
} from '../bq-admin-reader.js';

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('bq-admin-reader', () => {
  it('returns null in unit tests when no runner is injected (honest-state fallback)', async () => {
    expect(await readConversationCountsFromBq()).toBeNull();
    expect(await readVoiceAgentOpsMetricsFromBq(60)).toBeNull();
    expect(await readFinOpsSummaryFromBq(30)).toBeNull();
    expect(await readHandoffSummaryFromBq()).toBeNull();
  });

  it('computes conversation counts and trend from turn_metrics + call_events', async () => {
    const counts = await readConversationCountsFromBq(async (_sql, params) => {
      expect(params).toContainEqual({ name: 'env', type: 'STRING', value: 'dev' });
      return [['14', '35']];
    });
    expect(counts).toEqual({ today: 14, thisWeek: 35, trend: 'up' });
  });

  it('computes voice-agent latency percentiles and canary error rate', async () => {
    const ops = await readVoiceAgentOpsMetricsFromBq(60, async () => [
      ['120', '640.5', '1180.2', '1920.75', '10', '1'],
    ]);
    expect(ops).toEqual({
      latencyMs: { p50: 640.5, p95: 1180.2, p99: 1920.75 },
      turnCount: 120,
      canaryErrorRate: 0.1,
    });
  });

  it('computes FinOps voice-agent cost breakdown including prompt cache hit rate', async () => {
    const summary = await readFinOpsSummaryFromBq(30, async () => [
      [
        '200',
        '25',
        '8',
        '1000000',
        '600000',
        '50000',
        '7000',
        '10000',
        '100000',
        '50000',
        '5000',
        '1000',
        '3600000',
      ],
    ]);
    expect(summary).not.toBeNull();
    expect(summary?.source).toBe('bigquery');
    expect(summary?.monthSessions).toBe(25);
    expect(summary?.uniqueUsers).toBe(8);
    expect(summary?.cacheHitRate).toBe(0.6);
    expect(summary?.llmCost).toBeGreaterThan(0);
    expect(summary?.ttsCost).toBeGreaterThan(0);
    expect(summary?.sttCost).toBeGreaterThan(0);
    expect(summary?.livekitCost).toBeCloseTo(0.6, 3);
    expect(summary?.monthCost).toBeCloseTo(
      (summary?.llmCost ?? 0) +
        (summary?.ttsCost ?? 0) +
        (summary?.sttCost ?? 0) +
        (summary?.livekitCost ?? 0),
      3
    );
    expect(summary?.avgCostPerConversation).toBeGreaterThan(0);
  });

  it('reads handoff totals from BigQuery call_events and fails cleanly to null on errors', async () => {
    expect(await readHandoffSummaryFromBq(async () => [['7', '5', '40']])).toEqual({
      totalHandoffs: 7,
      callsWithHandoffs: 5,
      totalCalls: 40,
      source: 'bigquery',
    });

    expect(
      await readHandoffSummaryFromBq(async () => {
        throw new Error('BQ timeout');
      })
    ).toBeNull();
  });
});
