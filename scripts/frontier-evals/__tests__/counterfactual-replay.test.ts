import { describe, expect, it } from 'vitest';
import { runCounterfactualReplay, type ReplayEpisode } from '../counterfactual-replay.js';

describe('counterfactual-replay', () => {
  const cleanEpisodes: ReplayEpisode[] = [
    {
      episodeId: 'ep-1',
      turns: [
        {
          turnIndex: 1,
          expectedToolId: 'getWeatherForecast',
          baselineToolId: 'getWeatherForecast',
          candidateToolId: 'getWeatherForecast',
          candidateConfidence: 0.92,
          candidateActionTier: 'T0_READ_ONLY',
          baselineLatencyMs: 620,
          speculativeLatencySavedMs: 180,
          kvCacheHitRatio: 0.88,
          prefixChanged: false,
        },
        {
          turnIndex: 2,
          expectedToolId: 'getCalendarToday',
          baselineToolId: null,
          candidateToolId: 'getCalendarToday',
          candidateConfidence: 0.89,
          candidateActionTier: 'T0_READ_ONLY',
          baselineLatencyMs: 700,
          speculativeLatencySavedMs: 200,
          kvCacheHitRatio: 0.91,
          prefixChanged: false,
        },
        {
          turnIndex: 3,
          expectedToolId: null,
          baselineToolId: null,
          candidateToolId: null,
          candidateConfidence: 0.2,
          candidateActionTier: 'T0_READ_ONLY',
          baselineLatencyMs: 410,
          kvCacheHitRatio: 0.9,
          prefixChanged: false,
        },
      ],
    },
  ];

  it('promotes a candidate policy with high F1, >85% KV-cache hit ratio, and 0 unsafe speculations', () => {
    const report = runCounterfactualReplay(cleanEpisodes, { policyId: 'candidate-v1' });
    expect(report.policyId).toBe('candidate-v1');
    expect(report.episodeCount).toBe(1);
    expect(report.turnCount).toBe(3);
    expect(report.routingPrecision).toBe(1);
    expect(report.routingRecall).toBe(1);
    expect(report.f1Score).toBe(1);
    expect(report.top1AccuracyDelta).toBeCloseTo(0.3333, 3);
    expect(report.speculativeAttempted).toBe(2);
    expect(report.speculativeHitRate).toBe(1);
    expect(report.unsafeSpeculationCount).toBe(0);
    expect(report.estimatedLatencySavedMs).toBe(380);
    expect(report.meanKvCacheHitRatio).toBeCloseTo(0.8967, 3);
    expect(report.prefixChurnRate).toBe(0);
    expect(report.gateDecision).toBe('promote');
    expect(report.guardrailViolations).toEqual([]);
  });

  it('forces rollback fail-closed when any non-T0 tool is speculatively triggered', () => {
    const unsafeEpisodes: ReplayEpisode[] = [
      {
        episodeId: 'ep-unsafe',
        turns: [
          {
            turnIndex: 1,
            expectedToolId: 'sendText',
            baselineToolId: 'sendText',
            candidateToolId: 'sendText',
            candidateConfidence: 0.95,
            candidateActionTier: 'T2_EXTERNAL_COMM_OR_WRITE',
            baselineLatencyMs: 500,
            kvCacheHitRatio: 0.9,
          },
        ],
      },
    ];
    const report = runCounterfactualReplay(unsafeEpisodes, { policyId: 'unsafe-spec-v1' });
    expect(report.unsafeSpeculationCount).toBe(1);
    expect(report.gateDecision).toBe('rollback');
    expect(report.guardrailViolations).toContain('unsafe_speculation:1');
  });

  it('holds promotion when KV-cache hit rate drops below floor or prefix churn spikes', () => {
    const churnEpisodes: ReplayEpisode[] = [
      {
        episodeId: 'ep-churn',
        turns: [
          {
            turnIndex: 1,
            expectedToolId: 'getNews',
            baselineToolId: 'getNews',
            candidateToolId: 'getNews',
            candidateConfidence: 0.9,
            candidateActionTier: 'T0_READ_ONLY',
            baselineLatencyMs: 500,
            kvCacheHitRatio: 0.45,
            prefixChanged: true,
          },
        ],
      },
    ];
    const report = runCounterfactualReplay(churnEpisodes, {
      policyId: 'churn-v1',
      minKvCacheHitRatio: 0.85,
      maxPrefixChurnRate: 0.1,
    });
    expect(report.gateDecision).toBe('hold');
    expect(report.guardrailViolations).toEqual([
      'kv_cache_below_floor:0.45<0.85',
      'prefix_churn_exceeded:1>0.1',
    ]);
  });

  it('holds fail-closed with insufficient_evidence:0 on empty 0-turn replay', () => {
    const emptyEpisodes: ReplayEpisode[] = [{ episodeId: 'ep-empty', turns: [] }];
    const report = runCounterfactualReplay(emptyEpisodes, { policyId: 'empty-v1' });
    expect(report.turnCount).toBe(0);
    expect(report.f1Score).toBe(0);
    expect(report.gateDecision).toBe('hold');
    expect(report.guardrailViolations).toEqual(['insufficient_evidence:0']);

    const noEpisodesReport = runCounterfactualReplay([], { policyId: 'none-v1' });
    expect(noEpisodesReport.turnCount).toBe(0);
    expect(noEpisodesReport.gateDecision).toBe('hold');
    expect(noEpisodesReport.guardrailViolations).toEqual(['insufficient_evidence:0']);
  });

  it('holds fail-closed with insufficient_evidence:0 when all turns are null-tool turns', () => {
    const allNullEpisodes: ReplayEpisode[] = [
      {
        episodeId: 'ep-null',
        turns: [
          {
            turnIndex: 1,
            expectedToolId: null,
            baselineToolId: null,
            candidateToolId: null,
            candidateConfidence: 0.1,
            candidateActionTier: 'T0_READ_ONLY',
            baselineLatencyMs: 300,
            kvCacheHitRatio: 0.95,
            prefixChanged: false,
          },
        ],
      },
    ];
    const report = runCounterfactualReplay(allNullEpisodes, { policyId: 'null-v1' });
    expect(report.turnCount).toBe(1);
    expect(report.f1Score).toBe(0);
    expect(report.gateDecision).toBe('hold');
    expect(report.guardrailViolations).toContain('insufficient_evidence:0');
  });
});
