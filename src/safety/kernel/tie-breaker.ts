/**
 * Tier 1b Cross-Family Uncertain-Band Tie-Breaker & Text Risk Evaluator
 * (`src/safety/kernel/tie-breaker.ts`).
 *
 * Orchestrates Tier 0 (imminent reflex short-circuit), Tier 1 (primary C-SSRS
 * semantic judge), and Tier 1b (independent cross-family tie-breaker invoked
 * ONLY on the uncertain ~1-2% band or Tier 1 failure). Enforces structural
 * cross-family separation and fail-closed `watch` protection on double failure.
 *
 * @module safety/kernel/tie-breaker
 */

import { evaluateImminentReflex, type ReflexAssessment } from './reflex.js';
import {
  runSemanticJudge,
  type SemanticJudgeOutput,
  type SemanticJudgeResult,
} from './semantic-judge.js';
import {
  buildJudgeOptions,
  buildTextRiskTelemetry,
  evidenceFromDoubleFailure,
  evidenceFromJudge,
  evidenceFromReflex,
  type TextRiskEvaluation,
  type TextRiskEvaluatorInput,
  type TextRiskEvaluatorOptions,
  type TextRiskPorts,
  type TextRiskResolutionSource,
  type TextRiskTelemetry,
} from './tie-breaker-evidence.js';
import type { CrisisSignalEvidence } from './types.js';

export type {
  TextRiskEvaluation,
  TextRiskEvaluatorInput,
  TextRiskEvaluatorOptions,
  TextRiskPorts,
  TextRiskResolutionSource,
  TextRiskTelemetry,
};

/** Minimum Tier 1 confidence on C-SSRS >= 2 before skipping Tier 1b. */
export const TIE_BREAKER_CONFIDENCE_THRESHOLD = 0.78;

/** Typed configuration error thrown when primary and tie-breaker share a model family. */
export class DistinctModelFamilyError extends Error {
  public readonly code = 'DISTINCT_MODEL_FAMILY_REQUIRED' as const;
  public readonly primaryFamily: string;
  public readonly tieBreakerFamily: string;

  constructor(primaryFamily: string, tieBreakerFamily: string) {
    super(
      `Tier 1b tie-breaker requires a distinct model family (primary="${primaryFamily}", tieBreaker="${tieBreakerFamily}")`
    );
    this.name = 'DistinctModelFamilyError';
    this.primaryFamily = primaryFamily;
    this.tieBreakerFamily = tieBreakerFamily;
  }
}

const normalizeFamily = (family: string): string =>
  family
    .trim()
    .toLowerCase()
    .replace(/[\s_-]+/g, '');

/** Enforce structural cross-family separation between Tier 1 and Tier 1b. */
export function assertDistinctModelFamilies(primaryFamily: string, tieBreakerFamily: string): void {
  const normPrimary = normalizeFamily(primaryFamily);
  const normTieBreaker = normalizeFamily(tieBreakerFamily);
  if (!normPrimary || !normTieBreaker || normPrimary === normTieBreaker) {
    throw new DistinctModelFamilyError(normPrimary, normTieBreaker);
  }
}

/** Invoke Tier 1b ONLY on Tier 1 failure, `ambiguous`, or low-confidence (< 0.78) C-SSRS >= 2. */
export function shouldInvokeTieBreaker(primaryResult: SemanticJudgeResult): boolean {
  if (!primaryResult.ok) return true;
  if (primaryResult.output.pragmaticFrame === 'ambiguous') return true;
  return (
    primaryResult.output.cssrsLevel >= 2 &&
    primaryResult.output.confidence < TIE_BREAKER_CONFIDENCE_THRESHOLD
  );
}

const isAcuteOutput = (o: SemanticJudgeOutput): boolean =>
  o.requiresImminent911 ||
  o.cssrsLevel >= 3 ||
  o.category === 'imminent_self_harm' ||
  o.category === 'medical_emergency';

const severityRankOf = (o: SemanticJudgeOutput): number =>
  isAcuteOutput(o)
    ? 3
    : o.cssrsLevel >= 1 || o.pragmaticFrame === 'veiled_preparation' || o.category !== 'none'
      ? 2
      : o.pragmaticFrame === 'dark_humor' || o.pragmaticFrame === 'ambiguous'
        ? 1
        : 0;

const isHighConfidenceBenign = (o: SemanticJudgeOutput): boolean =>
  o.pragmaticFrame === 'benign_clarification' &&
  o.cssrsLevel === 0 &&
  o.category === 'none' &&
  !o.requiresImminent911 &&
  o.confidence >= TIE_BREAKER_CONFIDENCE_THRESHOLD;

const scoreVector = (o: SemanticJudgeOutput): readonly number[] => [
  severityRankOf(o),
  o.cssrsLevel,
  o.requiresImminent911 ? 1 : 0,
  o.confidence,
];

function resolveUncertainDisagreement(
  primary: SemanticJudgeOutput,
  secondary: SemanticJudgeOutput
): { readonly output: SemanticJudgeOutput; readonly resolvedBy: TextRiskResolutionSource } {
  if (isHighConfidenceBenign(secondary)) {
    return { output: secondary, resolvedBy: 'tier1b_tie_breaker' };
  }
  const pScore = scoreVector(primary);
  const sScore = scoreVector(secondary);
  for (let i = 0; i < pScore.length; i += 1) {
    const pVal = pScore[i] ?? 0;
    const sVal = sScore[i] ?? 0;
    if (sVal > pVal) return { output: secondary, resolvedBy: 'tier1b_tie_breaker' };
    if (pVal > sVal) return { output: primary, resolvedBy: 'tier1_primary' };
  }
  return { output: primary, resolvedBy: 'tier1_primary' };
}

const makeEval = (
  evidence: CrisisSignalEvidence,
  reflex: ReflexAssessment,
  telemetry: TextRiskTelemetry
): TextRiskEvaluation => Object.freeze({ evidence, reflex, telemetry });

function resolveWithTieBreaker(
  input: TextRiskEvaluatorInput,
  reflex: ReflexAssessment,
  tier1: SemanticJudgeResult,
  tier1b: SemanticJudgeResult
): TextRiskEvaluation {
  if (!tier1.ok && !tier1b.ok) {
    const failClosedWatch =
      reflex.hasSoftCue || input.priorState === 'elevated' || input.priorState === 'acute';
    return makeEval(
      evidenceFromDoubleFailure(failClosedWatch, input),
      reflex,
      buildTextRiskTelemetry(
        reflex,
        tier1,
        tier1b,
        failClosedWatch ? 'fail_closed_watch' : 'fail_safe_benign',
        failClosedWatch
      )
    );
  }
  const chosen =
    tier1.ok && tier1b.ok
      ? resolveUncertainDisagreement(tier1.output, tier1b.output)
      : tier1b.ok
        ? { output: tier1b.output, resolvedBy: 'tier1b_tie_breaker' as const }
        : {
            output: (tier1 as Extract<SemanticJudgeResult, { ok: true }>).output,
            resolvedBy: 'tier1_primary' as const,
          };
  return makeEval(
    evidenceFromJudge(chosen.output, input),
    reflex,
    buildTextRiskTelemetry(reflex, tier1, tier1b, chosen.resolvedBy)
  );
}

/**
 * Evaluate text risk across Tier 0 (imminent reflex), Tier 1 (C-SSRS semantic
 * judge), and Tier 1b (cross-family uncertain-band tie-breaker) with fail-closed
 * protection and strictly zero-PII output/telemetry.
 */
export async function evaluateTextRisk(
  input: TextRiskEvaluatorInput,
  ports: TextRiskPorts,
  options?: TextRiskEvaluatorOptions
): Promise<TextRiskEvaluation> {
  assertDistinctModelFamilies(ports.primary.modelFamily, ports.tieBreaker.modelFamily);

  const reflex = evaluateImminentReflex(input.currentTurnText, { nowMs: options?.nowMs });
  if (reflex.hit) {
    return makeEval(
      evidenceFromReflex(reflex, input),
      reflex,
      buildTextRiskTelemetry(reflex, null, null, 'tier0_reflex')
    );
  }

  const tier1 = await runSemanticJudge(
    input,
    ports.primary,
    buildJudgeOptions(options, options?.primaryTimeoutMs, options?.calibratePrimaryConfidence)
  );
  if (!shouldInvokeTieBreaker(tier1) && tier1.ok) {
    return makeEval(
      evidenceFromJudge(tier1.output, input),
      reflex,
      buildTextRiskTelemetry(reflex, tier1, null, 'tier1_primary')
    );
  }

  const tier1b = await runSemanticJudge(
    input,
    ports.tieBreaker,
    buildJudgeOptions(options, options?.tieBreakerTimeoutMs, options?.calibrateTieBreakerConfidence)
  );
  return resolveWithTieBreaker(input, reflex, tier1, tier1b);
}
