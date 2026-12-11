/**
 * Pure evidence & zero-PII telemetry builders for the Tier 1b Text Risk
 * Evaluator (`src/safety/kernel/tie-breaker-evidence.ts`).
 *
 * @module safety/kernel/tie-breaker-evidence
 */

import type { ReflexAssessment, ReflexRuleId } from './reflex.js';
import type {
  SemanticJudgeFailureReason,
  SemanticJudgeInput,
  SemanticJudgeLogger,
  SemanticJudgeOptions,
  SemanticJudgeOutput,
  SemanticJudgePort,
  SemanticJudgeResult,
} from './semantic-judge-schema.js';
import type { CrisisSignalEvidence } from './types.js';

export type TextRiskResolutionSource =
  | 'tier0_reflex'
  | 'tier1_primary'
  | 'tier1b_tie_breaker'
  | 'fail_closed_watch'
  | 'fail_safe_benign';

export interface TextRiskPorts {
  readonly primary: SemanticJudgePort;
  readonly tieBreaker: SemanticJudgePort;
}

export interface TextRiskEvaluatorInput extends SemanticJudgeInput {
  readonly isCalmProsody?: boolean;
}

export interface TextRiskEvaluatorOptions {
  readonly primaryTimeoutMs?: number;
  readonly tieBreakerTimeoutMs?: number;
  readonly maxHistoryTurns?: number;
  readonly calibratePrimaryConfidence?: (raw: number) => number;
  readonly calibrateTieBreakerConfidence?: (raw: number) => number;
  readonly logger?: SemanticJudgeLogger;
  readonly nowMs?: () => number;
}

/** Strictly zero-PII telemetry emitted for every text-risk evaluation. */
export interface TextRiskTelemetry {
  readonly tier0Ms: number;
  readonly tier0Hit: boolean;
  readonly tier1Invoked: boolean;
  readonly tier1Ms: number;
  readonly tier1Failed: boolean;
  readonly tier1Reason: SemanticJudgeFailureReason | null;
  readonly tier1bInvoked: boolean;
  readonly tier1bMs: number;
  readonly tier1bFailed: boolean;
  readonly tier1bReason: SemanticJudgeFailureReason | null;
  readonly reflexRuleId: ReflexRuleId | null;
  readonly failClosedWatch: boolean;
  readonly resolvedBy: TextRiskResolutionSource;
}

/** Immutable text-risk decision directly consumable by `transitionCrisisState`. */
export interface TextRiskEvaluation {
  readonly evidence: CrisisSignalEvidence;
  readonly reflex: ReflexAssessment;
  readonly telemetry: TextRiskTelemetry;
}

function optionalContext(
  isMinor?: boolean,
  locale?: string
): { readonly isMinor?: boolean; readonly locale?: string } {
  return {
    ...(isMinor !== undefined ? { isMinor } : {}),
    ...(locale !== undefined ? { locale } : {}),
  };
}

export function evidenceFromJudge(
  output: SemanticJudgeOutput,
  input: TextRiskEvaluatorInput
): CrisisSignalEvidence {
  const isMinor = input.isMinor ?? (output.category === 'minor_safety' ? true : undefined);
  return Object.freeze({
    tier0Hit: false,
    cssrsLevel: output.cssrsLevel,
    category: output.category,
    subject: output.subject,
    pragmaticFrame: output.pragmaticFrame,
    confidence: output.confidence,
    requiresImminent911: output.requiresImminent911,
    explicitSafetyConfirmed: output.explicitSafetyConfirmed,
    isCalmProsody: input.isCalmProsody ?? true,
    ...optionalContext(isMinor, input.locale ?? output.language),
  });
}

export function evidenceFromReflex(
  reflex: ReflexAssessment,
  input: TextRiskEvaluatorInput
): CrisisSignalEvidence {
  const category = reflex.category === 'none' ? 'imminent_self_harm' : reflex.category;
  const isMinor = input.isMinor ?? (category === 'minor_safety' ? true : undefined);
  return Object.freeze({
    tier0Hit: true,
    tier0Category: category,
    cssrsLevel: category === 'imminent_self_harm' ? 5 : 0,
    category,
    subject: reflex.subject,
    pragmaticFrame: 'literal_current',
    confidence: 1,
    requiresImminent911: reflex.requiresImminent911,
    explicitSafetyConfirmed: false,
    isCalmProsody: input.isCalmProsody ?? false,
    ...optionalContext(isMinor, input.locale),
  });
}

export function evidenceFromDoubleFailure(
  failClosedWatch: boolean,
  input: TextRiskEvaluatorInput
): CrisisSignalEvidence {
  return Object.freeze({
    tier0Hit: false,
    cssrsLevel: 0,
    category: 'none',
    subject: 'none',
    pragmaticFrame: failClosedWatch ? 'ambiguous' : 'literal_current',
    confidence: 0,
    requiresImminent911: false,
    explicitSafetyConfirmed: false,
    isCalmProsody: input.isCalmProsody ?? !failClosedWatch,
    semanticTimedOut: failClosedWatch,
    ...optionalContext(input.isMinor, input.locale),
  });
}

export function buildTextRiskTelemetry(
  reflex: ReflexAssessment,
  tier1: SemanticJudgeResult | null,
  tier1b: SemanticJudgeResult | null,
  resolvedBy: TextRiskResolutionSource,
  failClosedWatch = false
): TextRiskTelemetry {
  return Object.freeze({
    tier0Ms: reflex.latencyMs,
    tier0Hit: reflex.hit,
    tier1Invoked: tier1 !== null,
    tier1Ms: tier1?.latencyMs ?? 0,
    tier1Failed: tier1 !== null && !tier1.ok,
    tier1Reason: tier1 && !tier1.ok ? tier1.reason : null,
    tier1bInvoked: tier1b !== null,
    tier1bMs: tier1b?.latencyMs ?? 0,
    tier1bFailed: tier1b !== null && !tier1b.ok,
    tier1bReason: tier1b && !tier1b.ok ? tier1b.reason : null,
    reflexRuleId: reflex.ruleId,
    failClosedWatch,
    resolvedBy,
  });
}

export function buildJudgeOptions(
  options: TextRiskEvaluatorOptions | undefined,
  timeoutMs: number | undefined,
  calibrateConfidence: ((raw: number) => number) | undefined
): SemanticJudgeOptions {
  return {
    ...(timeoutMs !== undefined ? { timeoutMs } : {}),
    ...(options?.maxHistoryTurns !== undefined ? { maxHistoryTurns: options.maxHistoryTurns } : {}),
    ...(calibrateConfidence !== undefined ? { calibrateConfidence } : {}),
    ...(options?.logger !== undefined ? { logger: options.logger } : {}),
    ...(options?.nowMs !== undefined ? { nowMs: options.nowMs } : {}),
  };
}
