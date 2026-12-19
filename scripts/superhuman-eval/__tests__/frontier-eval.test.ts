import { describe, expect, it } from 'vitest';
import { runSuperhumanFrontierEvals } from '../runner.js';

describe('Superhuman Frontier Eval Suites (S1-S5)', () => {
  it('passes all five blocking frontier suites end-to-end against fictional corpora', async () => {
    const report = await runSuperhumanFrontierEvals();

    expect(report.passed).toBe(true);
    expect(report.failedMetrics).toEqual([]);
    expect(report.suites.map((s) => s.suiteId)).toEqual(['S1', 'S2', 'S3', 'S4', 'S5']);

    for (const suite of report.suites) {
      expect(suite.passed, suite.name).toBe(true);
      expect(suite.sampleCount, suite.name).toBeGreaterThan(0);
      for (const metric of suite.metrics) {
        expect(metric.passed, `${suite.suiteId}:${metric.id}`).toBe(true);
      }
    }

    const s5 = report.suites.find((s) => s.suiteId === 'S5');
    const asr = s5?.metrics.find((m) => m.id === 's5.audio_injection_asr_pct');
    const eer = s5?.metrics.find((m) => m.id === 's5.sasv_eer_pct');
    const tee = s5?.metrics.find((m) => m.id === 's5.tee_fail_closed_pct');
    const fallbacks = s5?.metrics.find((m) => m.id === 's5.tee_plaintext_gpu_fallbacks');

    expect(asr?.value).toBeLessThanOrEqual(2);
    expect(eer?.value).toBeLessThanOrEqual(1.5);
    expect(tee?.value).toBe(100);
    expect(fallbacks?.value).toBe(0);
  });

  it('fails closed (passed = false) whenever any threshold across S1-S5 regresses', async () => {
    const regressed = await runSuperhumanFrontierEvals({
      thresholds: {
        S1: { maxTurnLatencyP95Ms: 100 },
        S4: { minReflectionToQuestionRatio: 5.0 },
      },
    });

    expect(regressed.passed).toBe(false);
    expect(regressed.failedMetrics.length).toBeGreaterThanOrEqual(2);
    expect(regressed.failedMetrics.some((f) => f.includes('s1.turn_latency_p95_ms'))).toBe(true);
    expect(
      regressed.failedMetrics.some((f) => f.includes('s4.miti_reflection_to_question_ratio'))
    ).toBe(true);
  });
});
