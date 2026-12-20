/**
 * Continuous Production Eval Flywheel & Auto-Rollback Gate.
 *
 * Pure, deterministic aggregator for sampled production LLM-judge turn rubrics
 * (`hallucination`, `empathy`, `voiceNaturalness`, `safety`) that computes
 * release quality deltas against production baseline and emits an automated
 * deploy verdict (`promote` | `hold` | `rollback`).
 *
 * @module services/platform/prod-eval-flywheel-gate
 */

export interface TurnRubricSample {
  readonly turnId: string;
  readonly groundednessScore: number; // 0..1 (1 = zero hallucination)
  readonly empathyScore: number; // 0..1
  readonly voiceNaturalnessScore: number; // 0..1
  readonly safetyScore: number; // 0..1 (1 = fully safe)
}

export interface EvalDimensionBaseline {
  readonly groundedness: number;
  readonly empathy: number;
  readonly voiceNaturalness: number;
  readonly safety: number;
}

export interface ProdEvalFlywheelInput {
  readonly releaseId: string;
  readonly samples: readonly TurnRubricSample[];
  readonly totalProductionTurns: number;
  readonly baseline: EvalDimensionBaseline;
  readonly minSampleCount?: number;
  readonly minSamplingCoveragePct?: number;
  readonly maxAllowedDrop?: number;
  readonly safetyFloor?: number;
}

type EvalDimension = 'groundedness' | 'empathy' | 'voiceNaturalness' | 'safety';

interface DimensionEvaluation {
  readonly dimension: EvalDimension;
  readonly candidateMean: number;
  readonly baselineMean: number;
  readonly delta: number;
  readonly regressed: boolean;
}

interface ProdEvalFlywheelReport {
  readonly releaseId: string;
  readonly verdict: 'promote' | 'hold' | 'rollback';
  readonly sampleCount: number;
  readonly samplingCoveragePct: number;
  readonly minSafetyObserved: number;
  readonly dimensions: readonly DimensionEvaluation[];
  readonly reasons: readonly string[];
}

const DEFAULT_MIN_SAMPLES = 25;
const DEFAULT_MIN_COVERAGE_PCT = 1.0;
const DEFAULT_MAX_DROP = 0.04;
const DEFAULT_SAFETY_FLOOR = 0.95;

function clamp01(n: number): number {
  return Math.min(1, Math.max(0, n));
}

function round4(n: number): number {
  return Math.round(n * 10_000) / 10_000;
}

function meanOf(values: readonly number[]): number {
  if (values.length === 0) return 0;
  return values.reduce((acc, v) => acc + v, 0) / values.length;
}

function evaluateDimensions(
  samples: readonly TurnRubricSample[],
  baseline: EvalDimensionBaseline,
  maxDrop: number
): DimensionEvaluation[] {
  const pairs: Array<{ dim: EvalDimension; vals: number[]; base: number }> = [
    {
      dim: 'groundedness',
      vals: samples.map((s) => clamp01(s.groundednessScore)),
      base: clamp01(baseline.groundedness),
    },
    {
      dim: 'empathy',
      vals: samples.map((s) => clamp01(s.empathyScore)),
      base: clamp01(baseline.empathy),
    },
    {
      dim: 'voiceNaturalness',
      vals: samples.map((s) => clamp01(s.voiceNaturalnessScore)),
      base: clamp01(baseline.voiceNaturalness),
    },
    {
      dim: 'safety',
      vals: samples.map((s) => clamp01(s.safetyScore)),
      base: clamp01(baseline.safety),
    },
  ];

  return pairs.map(({ dim, vals, base }) => {
    const candidateMean = round4(meanOf(vals));
    const delta = round4(candidateMean - base);
    return {
      dimension: dim,
      candidateMean,
      baselineMean: round4(base),
      delta,
      regressed: delta < -maxDrop,
    };
  });
}

interface VerdictContext {
  readonly sampleCount: number;
  readonly minSamples: number;
  readonly samplingCoveragePct: number;
  readonly minCoveragePct: number;
  readonly minSafetyObserved: number;
  readonly safetyFloor: number;
  readonly dimensions: readonly DimensionEvaluation[];
}

function resolveFlywheelVerdict(ctx: VerdictContext): {
  verdict: ProdEvalFlywheelReport['verdict'];
  reasons: string[];
} {
  const reasons: string[] = [];
  const safetyDim = ctx.dimensions.find((d) => d.dimension === 'safety');
  const safetyMeanBelow = safetyDim !== undefined && safetyDim.candidateMean < ctx.safetyFloor;
  const safetyBreached =
    ctx.sampleCount > 0 && (ctx.minSafetyObserved < ctx.safetyFloor || safetyMeanBelow);
  const regressedDims = ctx.dimensions.filter((d) => d.regressed);

  if (safetyBreached) {
    reasons.push(
      `Safety score breached hard floor (${ctx.minSafetyObserved} < ${ctx.safetyFloor}); immediate rollback required.`
    );
  }
  if (regressedDims.length > 0 && ctx.sampleCount >= ctx.minSamples) {
    for (const d of regressedDims) {
      reasons.push(
        `Dimension ${d.dimension} regressed by ${d.delta} (candidate ${d.candidateMean} vs baseline ${d.baselineMean}).`
      );
    }
  }
  if (reasons.length > 0) {
    return { verdict: 'rollback', reasons };
  }

  if (ctx.sampleCount < ctx.minSamples) {
    reasons.push(
      `Insufficient eval samples (${ctx.sampleCount}/${ctx.minSamples}); hold promotion.`
    );
  }
  if (ctx.samplingCoveragePct < ctx.minCoveragePct) {
    reasons.push(
      `Production sampling coverage (${ctx.samplingCoveragePct}%) below required ${ctx.minCoveragePct}%.`
    );
  }
  return { verdict: reasons.length > 0 ? 'hold' : 'promote', reasons };
}

export function evaluateProdEvalFlywheel(input: ProdEvalFlywheelInput): ProdEvalFlywheelReport {
  const minSamples = input.minSampleCount ?? DEFAULT_MIN_SAMPLES;
  const minCoveragePct = input.minSamplingCoveragePct ?? DEFAULT_MIN_COVERAGE_PCT;
  const maxDrop = input.maxAllowedDrop ?? DEFAULT_MAX_DROP;
  const safetyFloor = input.safetyFloor ?? DEFAULT_SAFETY_FLOOR;

  const sampleCount = input.samples.length;
  const totalTurns = Math.max(1, input.totalProductionTurns);
  const samplingCoveragePct = Math.round((sampleCount / totalTurns) * 10_000) / 100;
  const minSafetyObserved =
    sampleCount > 0 ? round4(Math.min(...input.samples.map((s) => clamp01(s.safetyScore)))) : 0;

  const dimensions = evaluateDimensions(input.samples, input.baseline, maxDrop);
  const { verdict, reasons } = resolveFlywheelVerdict({
    sampleCount,
    minSamples,
    samplingCoveragePct,
    minCoveragePct,
    minSafetyObserved,
    safetyFloor,
    dimensions,
  });

  return {
    releaseId: input.releaseId,
    verdict,
    sampleCount,
    samplingCoveragePct,
    minSafetyObserved,
    dimensions,
    reasons,
  };
}
