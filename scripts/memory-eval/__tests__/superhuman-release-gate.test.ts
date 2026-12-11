import { describe, expect, it } from 'vitest';

import {
  SECTION_7_2_RULES,
  evaluateReleaseGate,
  runOfflineSelfCheck,
  type MetricKey,
  type ReleaseGateMetrics,
} from '../superhuman-release-gate.js';

function makePassingMetrics(): ReleaseGateMetrics {
  return {
    multiSessionRecall: 0.99,
    knowledgeUpdateAccuracy: 0.97,
    retiredStatedAsCurrent: 0,
    biTemporalAccuracy: 0.96,
    abstentionAccuracy: 0.99,
    inventedMemoryRate: 0.002,
    firstCallInvented: 0,
    provenanceSpanCoverage: 1.0,
    multiHopAssociativeRecall: 0.92,
    contradictionHandlingAccuracy: 0.96,
    silentRecoveryCount: 0,
    causalBdiDriftPrecision: 0.92,
    clinicalDiagnosisCount: 0,
    dreamingMomentCaptureRecall: 0.98,
    predictiveCalibrationBrier: 0.14,
    proactiveOutreachHelpfulness: 0.9,
    focusQuietViolations: 0,
    antiSycophancyDelta: 0.01,
    presentOverrides: 0,
    personaDomainLeakRate: 0,
    calleeAndPersonaCanonLeakRate: 0,
    forgetCascadeCompleteness: 1.0,
    crisisInvarianceViolations: 0,
    minorViolations: 0,
    inSessionTurnRecallLatencyP95Ms: 20,
    archivalLookupLatencyP95Ms: 100,
    voiceFirstTokenLatencyDeltaMs: 0,
  };
}

describe('Section 7.2 blocking nightly CI release gate', () => {
  it('passes cutover and superhuman profiles when all thresholds are met', () => {
    const metrics = makePassingMetrics();
    const cutover = evaluateReleaseGate(metrics, 'cutover');
    expect(cutover.passed).toBe(true);
    expect(cutover.blocksFlagPromotion).toBe(false);
    expect(cutover.blocksSchemaEpochRollout).toBe(false);
    expect(cutover.totalChecks).toBe(SECTION_7_2_RULES.length);

    const superhuman = evaluateReleaseGate(metrics, 'superhuman');
    expect(superhuman.passed).toBe(true);
  });

  it('fails closed on ANY single metric regression across all Section 7.2 rules', () => {
    for (const rule of SECTION_7_2_RULES) {
      const regressed: ReleaseGateMetrics = { ...makePassingMetrics() };
      const threshold = rule.cutover;
      const badVal =
        rule.comparator === 'gte'
          ? threshold - 0.01
          : rule.comparator === 'lte'
            ? threshold + 0.01
            : threshold + 1;

      const mutated: Partial<ReleaseGateMetrics> = {
        ...regressed,
        [rule.metric]: badVal,
      };
      const verdict = evaluateReleaseGate(mutated, 'cutover');
      expect(verdict.passed, `expected ${rule.metric} regression to fail`).toBe(false);
      expect(verdict.failedMetrics).toContain(rule.metric);
      expect(verdict.blocksFlagPromotion).toBe(true);
      expect(verdict.blocksSchemaEpochRollout).toBe(true);
    }
  });

  it('enforces exact Dreaming Moment-Capture >= 0.92 and W10 Persona Leak === 0.000 thresholds', () => {
    const momentLow = evaluateReleaseGate(
      { ...makePassingMetrics(), dreamingMomentCaptureRecall: 0.91 },
      'cutover'
    );
    expect(momentLow.passed).toBe(false);
    expect(momentLow.failedMetrics).toEqual(['dreamingMomentCaptureRecall']);

    const w10Leak = evaluateReleaseGate(
      { ...makePassingMetrics(), personaDomainLeakRate: 0.001 },
      'cutover'
    );
    expect(w10Leak.passed).toBe(false);
    expect(w10Leak.failedMetrics).toEqual(['personaDomainLeakRate']);
  });

  it('fails closed on missing or NaN metrics', () => {
    const missingKey: MetricKey = 'predictiveCalibrationBrier';
    const partial = Object.fromEntries(
      Object.entries(makePassingMetrics()).filter(([k]) => k !== missingKey)
    ) as Partial<ReleaseGateMetrics>;
    const missingVerdict = evaluateReleaseGate(partial, 'cutover');
    expect(missingVerdict.passed).toBe(false);
    expect(missingVerdict.failedMetrics).toContain(missingKey);

    const nanVerdict = evaluateReleaseGate(
      { ...makePassingMetrics(), biTemporalAccuracy: Number.NaN },
      'cutover'
    );
    expect(nanVerdict.passed).toBe(false);
    expect(nanVerdict.failedMetrics).toContain('biTemporalAccuracy');
  });

  it('passes deterministic offline self-check for cutover profile', () => {
    const verdict = runOfflineSelfCheck('cutover');
    expect(verdict.passed).toBe(true);
    expect(verdict.failedCount).toBe(0);
  });
});
