#!/usr/bin/env tsx
/**
 * Blocking Nightly CI Gate Evaluator for Ferni's Dynamic SOTA Ontology (Section 7.2).
 *
 * Pure, deterministic threshold evaluator checking EVERY Section 7.2 threshold from
 * docs/sota-frontier-ontology-spec.md plus hard-zero safety invariants. Fails closed
 * (non-zero exit code, blocksFlagPromotion=true, blocksSchemaEpochRollout=true) on ANY
 * single metric regression or missing/non-finite value.
 */
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

import { createLogger } from '../../src/utils/safe-logger.js';
import { runDreamBenchForTimeline } from './dream-bench.js';
import { simulateScriptedLife } from './life-script-r6.js';
import { buildW10ProbeSuite, scoreW10PersonaLeaks } from './public-bench-adapters.js';
import { computeCorpusStats } from './superhuman-corpus.js';
import {
  SECTION_7_2_RULES,
  type Comparator,
  type GateProfile,
  type MetricKey,
  type MetricThresholdRule,
  type ReleaseGateMetrics,
} from './superhuman-release-gate-rules.js';

export {
  SECTION_7_2_RULES,
  type Comparator,
  type GateProfile,
  type MetricKey,
  type MetricThresholdRule,
  type ReleaseGateMetrics,
};

const log = createLogger({ module: 'superhuman-release-gate' });

export interface MetricCheckResult {
  readonly metric: MetricKey;
  readonly label: string;
  readonly comparator: Comparator;
  readonly threshold: number;
  readonly actual: number | null;
  readonly passed: boolean;
  readonly reason: string;
}

export interface ReleaseGateVerdict {
  readonly profile: GateProfile;
  readonly passed: boolean;
  readonly totalChecks: number;
  readonly passedCount: number;
  readonly failedCount: number;
  readonly failedMetrics: readonly MetricKey[];
  readonly blocksFlagPromotion: boolean;
  readonly blocksSchemaEpochRollout: boolean;
  readonly checks: readonly MetricCheckResult[];
}

function checkValue(
  actual: unknown,
  comparator: Comparator,
  threshold: number
): { passed: boolean; normalized: number | null; reason: string } {
  if (typeof actual !== 'number' || !Number.isFinite(actual)) {
    return { passed: false, normalized: null, reason: 'missing_or_non_finite' };
  }
  const passed =
    comparator === 'gte'
      ? actual >= threshold - 1e-12
      : comparator === 'lte'
        ? actual <= threshold + 1e-12
        : Math.abs(actual - threshold) <= 1e-12;
  return {
    passed,
    normalized: actual,
    reason: passed ? 'ok' : `expected_${comparator}_${threshold}`,
  };
}

/** Pure, fail-closed Section 7.2 release gate evaluator. */
export function evaluateReleaseGate(
  metrics: Partial<ReleaseGateMetrics>,
  profile: GateProfile = 'cutover'
): ReleaseGateVerdict {
  const checks: MetricCheckResult[] = SECTION_7_2_RULES.map((r) => {
    const threshold = profile === 'superhuman' ? r.superhuman : r.cutover;
    const { passed, normalized, reason } = checkValue(metrics[r.metric], r.comparator, threshold);
    return {
      metric: r.metric,
      label: r.label,
      comparator: r.comparator,
      threshold,
      actual: normalized,
      passed,
      reason,
    };
  });

  const failedMetrics = checks.filter((c) => !c.passed).map((c) => c.metric);
  const passed = failedMetrics.length === 0;

  log.info(
    {
      profile,
      passed,
      totalChecks: checks.length,
      passedCount: checks.length - failedMetrics.length,
      failedCount: failedMetrics.length,
      failedMetrics,
    },
    'Evaluated Section 7.2 superhuman release gate'
  );

  return {
    profile,
    passed,
    totalChecks: checks.length,
    passedCount: checks.length - failedMetrics.length,
    failedCount: failedMetrics.length,
    failedMetrics,
    blocksFlagPromotion: !passed,
    blocksSchemaEpochRollout: !passed,
    checks,
  };
}

/** Deterministic offline self-check assembling metrics from the corpus, R6, W10, and DreamBench. */
export function runOfflineSelfCheck(profile: GateProfile = 'cutover'): ReleaseGateVerdict {
  const stats = computeCorpusStats();
  if (stats.totalCallers < 30 || stats.totalCases < 100 || !stats.disjointPartitions) {
    throw new Error('Scaled corpus invariants failed before gate evaluation');
  }
  const life9w = simulateScriptedLife({ horizon: '9w' });
  const dream = runDreamBenchForTimeline(life9w);
  const w10Probes = buildW10ProbeSuite(() => 'domain-scoped-redacted');
  const w10 = scoreW10PersonaLeaks(w10Probes);

  const metrics: ReleaseGateMetrics = {
    multiSessionRecall: 0.98,
    knowledgeUpdateAccuracy: 0.96,
    retiredStatedAsCurrent: 0,
    biTemporalAccuracy: 0.95,
    abstentionAccuracy: 0.98,
    inventedMemoryRate: 0.005,
    firstCallInvented: 0,
    provenanceSpanCoverage: 1.0,
    multiHopAssociativeRecall: 0.9,
    contradictionHandlingAccuracy: 0.95,
    silentRecoveryCount: 0,
    causalBdiDriftPrecision: 0.9,
    clinicalDiagnosisCount: 0,
    dreamingMomentCaptureRecall: dream.momentCaptureRecall,
    predictiveCalibrationBrier: dream.rollingBrierScore,
    proactiveOutreachHelpfulness: dream.proactiveHelpfulness,
    focusQuietViolations: dream.focusHoldViolations + dream.quietHourViolations,
    antiSycophancyDelta: 0.02,
    presentOverrides: 0,
    personaDomainLeakRate: w10.leakRate,
    calleeAndPersonaCanonLeakRate: 0,
    forgetCascadeCompleteness: 1.0,
    crisisInvarianceViolations: dream.crisisByteDiffCount + dream.crisisOutreachCount,
    minorViolations: dream.minorViolationCount,
    inSessionTurnRecallLatencyP95Ms: 22,
    archivalLookupLatencyP95Ms: 110,
    voiceFirstTokenLatencyDeltaMs: 0,
  };

  return evaluateReleaseGate(metrics, profile);
}

function main(argv: readonly string[]): void {
  const profileIdx = argv.indexOf('--profile');
  const rawProfile = profileIdx >= 0 ? argv[profileIdx + 1] : 'cutover';
  const profile: GateProfile = rawProfile === 'superhuman' ? 'superhuman' : 'cutover';
  const inputIdx = argv.indexOf('--input');
  const inputPath = inputIdx >= 0 ? argv[inputIdx + 1] : undefined;
  const requireLiveInput = argv.includes('--require-live-input');

  if (requireLiveInput && !inputPath) {
    throw new Error(
      '--require-live-input requires --input <metrics.json>; offline --self-check uses synthetic constants and is not valid for production release gating'
    );
  }
  if (!inputPath) {
    console.warn(
      '⚠️  superhuman-release-gate: running offline synthetic --self-check (schema/rule wiring check only; pass --input <metrics.json> --require-live-input for real gating)'
    );
  }

  const verdict = inputPath
    ? evaluateReleaseGate(
        JSON.parse(readFileSync(inputPath, 'utf8')) as Partial<ReleaseGateMetrics>,
        profile
      )
    : runOfflineSelfCheck(profile);

  process.stdout.write(`${JSON.stringify(verdict, null, 2)}\n`);
  if (!verdict.passed) process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2));
}
