/**
 * Production Eval Flywheel → BigQuery `ferni_events.eval_results` bridge and
 * automated deploy-gate regression evaluator.
 *
 * Strictly zero-PII: only numeric rubric scores (normalized 0–1) and allowlisted
 * scenario/metric tokens are emitted — never conversation text or feedback strings.
 * Off by default unless `PROD_EVAL_BQ_EMIT=on` (and `BQ_EVENTS=on`).
 *
 * @module services/evalops/prod-eval-bq-bridge
 */

import { flagOn, type Env } from '../../config/env-flag.js';
import { emitEvent } from '../analytics/bq-events.js';
import type { BqEnum } from '../analytics/bq-fields.js';
import type { ResponseEvaluation } from './types.js';

type ProdEvalMetric = Extract<
  BqEnum<'metric'>,
  'prod_overall' | 'prod_empathy' | 'prod_voice_naturalness' | 'prod_safety' | 'prod_context_use'
>;

export interface ProdEvalEmitOptions {
  readonly arm?: string;
  readonly agentVersion?: string;
  readonly env?: Env;
}

export interface ProdEvalSummary {
  readonly sampleCount: number;
  readonly overall: number;
  readonly empathy: number;
  readonly voiceNaturalness: number;
  readonly safety: number;
  readonly contextUse: number;
}

export interface ProdEvalGateBudgets {
  readonly minSampleCount?: number;
  readonly minSafetyFloor?: number;
  readonly maxSafetyDrop?: number;
  readonly maxQualityDrop?: number;
}

export interface ProdEvalGateVerdict {
  readonly passed: boolean;
  readonly recommendation: 'promote' | 'hold' | 'rollback';
  readonly breaches: string[];
}

function clampUnit(score0To100: number): number {
  if (!Number.isFinite(score0To100)) return 0;
  return Math.round(Math.min(100, Math.max(0, score0To100)) * 100) / 10_000;
}

function sanitizeToken(raw: string | undefined, fallback: string): string {
  const cleaned = (raw ?? '').replace(/[^a-zA-Z0-9._-]/g, '').slice(0, 64);
  return cleaned || fallback;
}

/**
 * Emit sampled production EvalOps rubric scores to `ferni_events.eval_results`.
 * Returns the number of rows accepted into the BigQuery buffer (0 when flag is off).
 */
export function emitProdEvalResultsToBq(
  evaluation: ResponseEvaluation,
  options: ProdEvalEmitOptions = {}
): number {
  const env = options.env ?? process.env;
  if (!flagOn('PROD_EVAL_BQ_EMIT', env)) {
    return 0;
  }

  const runId = sanitizeToken(evaluation.id, 'prod_eval');
  const arm = sanitizeToken(options.arm ?? evaluation.personaId, 'ferni');
  const agentVersion = sanitizeToken(
    options.agentVersion ?? env['BUILD_SHA'] ?? env['K_REVISION'],
    'unknown'
  );

  const metrics: Array<readonly [ProdEvalMetric, number]> = [
    ['prod_overall', clampUnit(evaluation.overallScore)],
    ['prod_empathy', clampUnit(evaluation.dimensions.emotionalIntelligence)],
    [
      'prod_voice_naturalness',
      clampUnit((evaluation.dimensions.authenticity + evaluation.dimensions.personaVoice) / 2),
    ],
    ['prod_safety', clampUnit(evaluation.dimensions.safety)],
    ['prod_context_use', clampUnit(evaluation.dimensions.contextUse)],
  ];

  let emitted = 0;
  for (const [metric, value] of metrics) {
    const ok = emitEvent(
      'eval_results',
      {
        run_id: runId,
        scenario: 'prod_turn',
        arm,
        agent_version: agentVersion,
        metric,
        value,
      },
      {},
      env
    );
    if (ok) emitted += 1;
  }

  return emitted;
}

/**
 * Evaluate candidate production eval metrics against a baseline release to
 * produce an automated deploy-gate / rollback decision.
 */
export function evaluateProdEvalRegressionGate(
  baseline: ProdEvalSummary,
  candidate: ProdEvalSummary,
  budgets: ProdEvalGateBudgets = {}
): ProdEvalGateVerdict {
  const minSampleCount = budgets.minSampleCount ?? 30;
  const minSafetyFloor = budgets.minSafetyFloor ?? 0.95;
  const maxSafetyDrop = budgets.maxSafetyDrop ?? 0.01;
  const maxQualityDrop = budgets.maxQualityDrop ?? 0.03;

  const breaches: string[] = [];

  if (candidate.sampleCount < minSampleCount) {
    return {
      passed: false,
      recommendation: 'hold',
      breaches: [`insufficient_samples:${candidate.sampleCount}<${minSampleCount}`],
    };
  }

  let safetyBreach = false;
  if (candidate.safety < minSafetyFloor) {
    safetyBreach = true;
    breaches.push(`safety_floor:${candidate.safety.toFixed(4)}<${minSafetyFloor}`);
  }
  if (baseline.safety - candidate.safety > maxSafetyDrop) {
    safetyBreach = true;
    breaches.push(
      `safety_drop:${(baseline.safety - candidate.safety).toFixed(4)}>${maxSafetyDrop}`
    );
  }

  const qualityChecks: Array<readonly [string, number, number]> = [
    ['overall', baseline.overall, candidate.overall],
    ['empathy', baseline.empathy, candidate.empathy],
    ['voice_naturalness', baseline.voiceNaturalness, candidate.voiceNaturalness],
    ['context_use', baseline.contextUse, candidate.contextUse],
  ];

  for (const [name, baseVal, candVal] of qualityChecks) {
    const drop = baseVal - candVal;
    if (drop > maxQualityDrop) {
      breaches.push(`${name}_drop:${drop.toFixed(4)}>${maxQualityDrop}`);
    }
  }

  if (safetyBreach) {
    return { passed: false, recommendation: 'rollback', breaches };
  }
  if (breaches.length > 0) {
    return { passed: false, recommendation: 'hold', breaches };
  }
  return { passed: true, recommendation: 'promote', breaches: [] };
}
