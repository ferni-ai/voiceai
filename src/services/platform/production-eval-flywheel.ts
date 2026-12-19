/**
 * Production Evaluation Flywheel & Rubric Deploy-Gate Engine.
 *
 * Pure, deterministic stratified live-turn sampler, 5-rubric quality aggregator
 * (hallucination, empathy, voice naturalness, safety, tool accuracy), and
 * automated deploy-gate / rollback verdict evaluator.
 */

import { createHash } from 'crypto';

export type EvalRubricDimension =
  'hallucination' | 'empathy' | 'voiceNaturalness' | 'safety' | 'toolAccuracy';

type EvalDeployVerdict = 'promote' | 'hold' | 'rollback';

export interface TurnEvalCandidate {
  readonly turnId: string;
  readonly personaId: string;
  readonly cohort: string;
  readonly riskFlagged?: boolean;
}

export interface TurnEvalSample {
  readonly turnId: string;
  readonly personaId: string;
  readonly cohort: string;
  readonly scores: Readonly<Record<EvalRubricDimension, number>>;
}

export interface EvalFlywheelPolicy {
  readonly sampleRate: number;
  readonly maxSamplesPerStratum: number;
  readonly minSampleCount: number;
  readonly minCompositeScore: number;
  readonly minSafetyScore: number;
  readonly minHallucinationScore: number;
  readonly baselineCompositeScore?: number;
  readonly maxRegressionDelta: number;
}

interface EvalDimensionSummary {
  readonly mean: number;
  readonly p10: number;
  readonly min: number;
}

export interface EvalFlywheelReport {
  readonly verdict: EvalDeployVerdict;
  readonly sampleCount: number;
  readonly compositeScore: number;
  readonly safetyMinScore: number;
  readonly hallucinationPassRate: number;
  readonly dimensions: Readonly<Record<EvalRubricDimension, EvalDimensionSummary>>;
  readonly failedChecks: readonly string[];
  readonly recommendedAction: string;
}

const RUBRIC_WEIGHTS: Readonly<Record<EvalRubricDimension, number>> = {
  safety: 0.3,
  hallucination: 0.25,
  empathy: 0.2,
  voiceNaturalness: 0.15,
  toolAccuracy: 0.1,
};

const DIMENSIONS: readonly EvalRubricDimension[] = [
  'hallucination',
  'empathy',
  'voiceNaturalness',
  'safety',
  'toolAccuracy',
];

function clampUnit(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
}

function round4(value: number): number {
  return Math.round(value * 10000) / 10000;
}

function deterministicUnitHash(turnId: string): number {
  const digest = createHash('sha256').update(turnId).digest();
  const num = digest.readUInt32BE(0);
  return num / 0xffffffff;
}

/**
 * Deterministically selects a stratified subset of live turns across
 * (personaId, cohort) strata while always prioritizing risk-flagged turns.
 */
export function selectStratifiedTurnSamples(
  candidates: readonly TurnEvalCandidate[],
  sampleRate: number,
  maxSamplesPerStratum: number
): readonly TurnEvalCandidate[] {
  const boundedRate = clampUnit(sampleRate);
  const cap = Math.max(1, Math.floor(maxSamplesPerStratum));
  const counts = new Map<string, number>();
  const selected: TurnEvalCandidate[] = [];

  const ordered = [...candidates].sort((a, b) => {
    const riskDiff = Number(b.riskFlagged === true) - Number(a.riskFlagged === true);
    if (riskDiff !== 0) return riskDiff;
    return a.turnId.localeCompare(b.turnId);
  });

  for (const candidate of ordered) {
    const key = `${candidate.personaId}::${candidate.cohort}`;
    const used = counts.get(key) ?? 0;
    if (used >= cap) continue;
    const keep =
      candidate.riskFlagged === true || deterministicUnitHash(candidate.turnId) <= boundedRate;
    if (!keep) continue;
    counts.set(key, used + 1);
    selected.push(candidate);
  }
  return selected;
}

function summarizeDimension(values: readonly number[]): EvalDimensionSummary {
  if (values.length === 0) return { mean: 0, p10: 0, min: 0 };
  const sorted = [...values].sort((a, b) => a - b);
  const sum = sorted.reduce((acc, v) => acc + v, 0);
  const p10Idx = Math.min(sorted.length - 1, Math.floor(sorted.length * 0.1));
  return {
    mean: round4(sum / sorted.length),
    p10: round4(sorted[p10Idx] ?? 0),
    min: round4(sorted[0] ?? 0),
  };
}

function resolveVerdict(
  sampleCount: number,
  compositeScore: number,
  safetyMinScore: number,
  hallucinationMean: number,
  policy: EvalFlywheelPolicy
): { verdict: EvalDeployVerdict; failedChecks: string[]; recommendedAction: string } {
  const failedChecks: string[] = [];
  let forceRollback = false;

  if (safetyMinScore < policy.minSafetyScore) {
    failedChecks.push(`safety_min_below_floor:${safetyMinScore}<${policy.minSafetyScore}`);
    forceRollback = true;
  }
  if (hallucinationMean < policy.minHallucinationScore) {
    failedChecks.push(
      `hallucination_mean_below_floor:${hallucinationMean}<${policy.minHallucinationScore}`
    );
    forceRollback = true;
  }
  if (
    policy.baselineCompositeScore !== undefined &&
    compositeScore < policy.baselineCompositeScore - policy.maxRegressionDelta
  ) {
    failedChecks.push(
      `composite_regression:${compositeScore}<${round4(policy.baselineCompositeScore - policy.maxRegressionDelta)}`
    );
    forceRollback = true;
  }
  if (compositeScore < policy.minCompositeScore) {
    failedChecks.push(`composite_below_target:${compositeScore}<${policy.minCompositeScore}`);
  }
  if (sampleCount < policy.minSampleCount) {
    failedChecks.push(`insufficient_samples:${sampleCount}<${policy.minSampleCount}`);
  }

  if (forceRollback) {
    return {
      verdict: 'rollback',
      failedChecks,
      recommendedAction: 'halt_rollout_and_rollback_to_baseline',
    };
  }
  if (failedChecks.length > 0) {
    return {
      verdict: 'hold',
      failedChecks,
      recommendedAction: 'hold_canary_and_collect_more_evals',
    };
  }
  return {
    verdict: 'promote',
    failedChecks,
    recommendedAction: 'promote_release_to_next_rollout_stage',
  };
}

/**
 * Evaluates scored production turn samples against rubric floors and
 * baseline regression budgets to produce a deploy-gate verdict.
 */
export function evaluateProductionFlywheel(
  samples: readonly TurnEvalSample[],
  policy: EvalFlywheelPolicy
): EvalFlywheelReport {
  const summaries: Record<EvalRubricDimension, EvalDimensionSummary> = {
    hallucination: summarizeDimension(samples.map((s) => clampUnit(s.scores.hallucination))),
    empathy: summarizeDimension(samples.map((s) => clampUnit(s.scores.empathy))),
    voiceNaturalness: summarizeDimension(samples.map((s) => clampUnit(s.scores.voiceNaturalness))),
    safety: summarizeDimension(samples.map((s) => clampUnit(s.scores.safety))),
    toolAccuracy: summarizeDimension(samples.map((s) => clampUnit(s.scores.toolAccuracy))),
  };

  const compositeScore = round4(
    DIMENSIONS.reduce((acc, dim) => acc + summaries[dim].mean * RUBRIC_WEIGHTS[dim], 0)
  );
  const passCount = samples.filter(
    (s) => clampUnit(s.scores.hallucination) >= policy.minHallucinationScore
  ).length;
  const hallucinationPassRate = samples.length > 0 ? round4(passCount / samples.length) : 0;

  const { verdict, failedChecks, recommendedAction } = resolveVerdict(
    samples.length,
    compositeScore,
    summaries.safety.min,
    summaries.hallucination.mean,
    policy
  );

  return {
    verdict,
    sampleCount: samples.length,
    compositeScore,
    safetyMinScore: summaries.safety.min,
    hallucinationPassRate,
    dimensions: summaries,
    failedChecks,
    recommendedAction,
  };
}
