/**
 * Automated Full-Duplex Voice Canary Gate & Multi-Scenario Scorecard Engine.
 */

import { aggregateCohort } from './canary-cohort-metrics.js';
import {
  replayAcousticCallTrace,
  type AcousticReplayResult,
  type AcousticReplayTrace,
} from './call-replay-harness.js';
import type {
  CanaryDecision,
  CanaryDiagnosticTag,
  CanaryFinding,
  CanaryThresholds,
  EvaluateVoiceCanaryOptions,
  VoiceCanaryEvaluation,
  VoiceEvalScorePayload,
} from './canary-gate-types.js';
import { checkHardInvariants, checkHumannessAndVsHuman } from './canary-quality-checks.js';
import { checkTimingAndTurnTaking } from './canary-timing-checks.js';
import { computeMetricDeltas, formatCanaryMarkdown } from './canary-verdict-format.js';

export const DEFAULT_CANARY_THRESHOLDS: CanaryThresholds = {
  minRuns: 1,
  sttWerBaselineMax: 0.04,
  sttWerRollbackMax: 0.08,
  sttWerMaxDelta: 0.04,
  replyDelayP50CeilingMs: 2200,
  replyDelayP50RollbackDeltaMs: 250,
  replyDelayP50HoldDeltaMs: 120,
  replyDelayP90RollbackDeltaMs: 400,
  replyDelayP90HoldDeltaMs: 250,
  perceivedDelayP50RollbackDeltaMs: 250,
  perceivedDelayP50HoldDeltaMs: 120,
  bargeInYieldMaxMs: 350,
  bargeInYieldMaxDeltaMs: 100,
  bcSteppedOnMaxRate: 0.25,
  midTurnCutoffMaxRate: 0,
  filledPausesMin: 1.0,
  filledPausesMax: 4.0,
  selfRepairRateMin: 0.08,
  questionEndRateMax: 0.2,
  wordsSpreadMin: 6,
  t4HoldBloatDeltaMs: 400,
  t4HoldBloatRollbackDeltaMs: 600,
  coldPodT1FloorMs: 2800,
  coldPodT1SpikeAboveRestMs: 1000,
};

/** Evaluates candidate vs baseline voice-eval cohorts and returns a canary verdict. */
export function evaluateVoiceCanary(
  baselinePayloads: readonly VoiceEvalScorePayload[],
  candidatePayloads: readonly VoiceEvalScorePayload[],
  options: EvaluateVoiceCanaryOptions = {}
): VoiceCanaryEvaluation {
  const thresholds: CanaryThresholds = {
    ...DEFAULT_CANARY_THRESHOLDS,
    ...options.thresholds,
    minRuns: options.minRuns ?? options.thresholds?.minRuns ?? DEFAULT_CANARY_THRESHOLDS.minRuns,
  };
  const baseline = aggregateCohort(baselinePayloads);
  const candidate = aggregateCohort(candidatePayloads);
  const deltas = computeMetricDeltas(baseline, candidate);
  const findings: CanaryFinding[] = [];

  if (candidate.runs === 0 || candidate.runs < thresholds.minRuns) {
    const message = `Observed ${candidate.runs} candidate run(s), require >= ${thresholds.minRuns}`;
    findings.push({
      severity: 'hold',
      tag: 'insufficient_evidence',
      metric: 'candidateRuns',
      message,
      baseline: baseline.runs,
      candidate: candidate.runs,
      threshold: thresholds.minRuns,
    });
  } else {
    if (candidate.timingInvalidRuns >= candidate.runs) {
      findings.push({
        severity: 'hold',
        tag: 'timing_invalid',
        metric: 'callerAudio.timingInvalid',
        message: `All ${candidate.runs} candidate run(s) had invalid caller audio timing`,
        candidate: candidate.timingInvalidRuns,
      });
    }
    checkHardInvariants(baseline, candidate, thresholds, findings);
    checkTimingAndTurnTaking(baseline, candidate, thresholds, findings);
    checkHumannessAndVsHuman(baseline, candidate, thresholds, findings);
  }

  const decision: CanaryDecision = findings.some((f) => f.severity === 'rollback')
    ? 'rollback'
    : findings.some((f) => f.severity === 'hold')
      ? 'hold'
      : 'promote';
  const diagnosticTags: CanaryDiagnosticTag[] = [...new Set(findings.map((f) => f.tag))];
  const summaryMarkdown = formatCanaryMarkdown(
    decision,
    [options.baselineLabel ?? 'baseline', options.candidateLabel ?? 'candidate'],
    baseline,
    candidate,
    deltas,
    findings,
    diagnosticTags
  );

  return {
    decision,
    baselineRuns: baseline.runs,
    candidateRuns: candidate.runs,
    baseline,
    candidate,
    deltas,
    findings,
    diagnosticTags,
    summaryMarkdown,
  };
}

export interface AcousticReplayCanaryResult {
  readonly evaluation: VoiceCanaryEvaluation;
  readonly baselineResults: readonly AcousticReplayResult[];
  readonly candidateResults: readonly AcousticReplayResult[];
}

/**
 * Deterministically replay baseline and candidate 20 ms acoustic call traces
 * through the production voice arbiters and grade them via `evaluateVoiceCanary`.
 */
export function evaluateAcousticReplayCanary(
  baselineTraces: readonly AcousticReplayTrace[],
  candidateTraces: readonly AcousticReplayTrace[],
  options: EvaluateVoiceCanaryOptions = {}
): AcousticReplayCanaryResult {
  const baselineResults = baselineTraces.map((trace) => replayAcousticCallTrace(trace));
  const candidateResults = candidateTraces.map((trace) => replayAcousticCallTrace(trace));
  const evaluation = evaluateVoiceCanary(
    baselineResults.map((result) => result.scorePayload),
    candidateResults.map((result) => result.scorePayload),
    options
  );
  return { evaluation, baselineResults, candidateResults };
}
