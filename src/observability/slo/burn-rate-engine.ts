/**
 * Pure deterministic Google SRE multi-window multi-burn-rate evaluator.
 *
 * When `SRE_BURN_RATE_ALERTS` is off (default), returns deterministic NOOP
 * evaluations with empty alerts and byte-identical flag-off parity.
 * All emitted breach objects and structured log lines are strictly zero-PII.
 *
 * @module observability/slo/burn-rate-engine
 */
import { flagOn } from '../../config/env-flag.js';
import { createLogger } from '../../utils/safe-logger.js';

import {
  SEVERITY_RANK,
  computeBurnRate,
  computeRemainingBudgetPercent,
  evaluateWindowRule,
  pickHigherSeverity,
  validateSamples,
} from './burn-rate-math.js';

import type { Env } from '../../config/env-flag.js';
import type {
  SloWindowSamples,
  SuppressionReason,
  WindowRuleEvaluation,
  WindowSample,
} from './burn-rate-math.js';
import type {
  BurnRuleId,
  BurnSeverity,
  BurnWindowRule,
  SliType,
  SloCatalog,
  SloId,
  SloTarget,
  WindowKey,
} from './slo-catalog.js';

export { computeBurnRate, computeRemainingBudgetPercent };
export type { SloWindowSamples, SuppressionReason, WindowRuleEvaluation, WindowSample };

const log = createLogger({ module: 'slo-burn-rate' });

export interface EvaluateSloBurnOptions {
  readonly env?: Env;
  readonly nowMs?: number;
}

export interface SloBurnBreach {
  readonly sloId: SloId;
  readonly sliType: SliType;
  readonly ruleId: BurnRuleId;
  readonly severity: BurnSeverity;
  readonly burnRateThreshold: number;
  readonly shortWindow: WindowKey;
  readonly longWindow: WindowKey;
  readonly shortBurnRate: number;
  readonly longBurnRate: number;
  readonly shortTotalEvents: number;
  readonly shortBadEvents: number;
  readonly longTotalEvents: number;
  readonly longBadEvents: number;
  readonly remainingBudgetPercent: number;
  readonly evaluatedAtIso: string;
}

export interface SloBurnEvaluation {
  readonly enabled: boolean;
  readonly sloId: SloId;
  readonly sliType: SliType;
  readonly target: number;
  readonly errorBudget: number;
  readonly remainingBudgetPercent: number;
  readonly highestSeverity: BurnSeverity | null;
  readonly rules: readonly WindowRuleEvaluation[];
  readonly breaches: readonly SloBurnBreach[];
  readonly evaluatedAtIso: string;
}

export interface AllSlosBurnEvaluation {
  readonly enabled: boolean;
  readonly catalogVersion: number;
  readonly highestSeverity: BurnSeverity | null;
  readonly evaluations: readonly SloBurnEvaluation[];
  readonly breaches: readonly SloBurnBreach[];
  readonly evaluatedAtIso: string;
}

/** True when `SRE_BURN_RATE_ALERTS` is enabled in `env` (default: off). */
export function isSloBurnAlertsEnabled(env: Env = process.env): boolean {
  return flagOn('SRE_BURN_RATE_ALERTS', env);
}

function resolveEvaluatedAtIso(nowMs: number | undefined): string {
  const timestamp = nowMs ?? Date.now();
  if (!Number.isFinite(timestamp)) {
    throw new RangeError('nowMs must be a finite timestamp');
  }
  return new Date(timestamp).toISOString();
}

function toBreach(
  slo: SloTarget,
  ruleEval: WindowRuleEvaluation,
  remainingBudgetPercent: number,
  evaluatedAtIso: string
): SloBurnBreach {
  return {
    sloId: slo.id,
    sliType: slo.sliType,
    ruleId: ruleEval.ruleId,
    severity: ruleEval.severity,
    burnRateThreshold: ruleEval.burnRateThreshold,
    shortWindow: ruleEval.shortWindow,
    longWindow: ruleEval.longWindow,
    shortBurnRate: ruleEval.shortBurnRate,
    longBurnRate: ruleEval.longBurnRate,
    shortTotalEvents: ruleEval.shortTotalEvents,
    shortBadEvents: ruleEval.shortBadEvents,
    longTotalEvents: ruleEval.longTotalEvents,
    longBadEvents: ruleEval.longBadEvents,
    remainingBudgetPercent,
    evaluatedAtIso,
  };
}

/**
 * Evaluates a single SLO across all configured multi-window burn-rate rules.
 * Guaranteed NOOP with empty alerts when `SRE_BURN_RATE_ALERTS` is off.
 */
export function evaluateSloBurn(
  slo: SloTarget,
  burnWindows: readonly BurnWindowRule[],
  samples: SloWindowSamples,
  options: EvaluateSloBurnOptions = {}
): SloBurnEvaluation {
  const evaluatedAtIso = resolveEvaluatedAtIso(options.nowMs);
  if (!isSloBurnAlertsEnabled(options.env)) {
    return {
      enabled: false,
      sloId: slo.id,
      sliType: slo.sliType,
      target: slo.target,
      errorBudget: slo.errorBudget,
      remainingBudgetPercent: 100,
      highestSeverity: null,
      rules: [],
      breaches: [],
      evaluatedAtIso,
    };
  }

  validateSamples(samples, slo.id);
  const remainingBudgetPercent = computeRemainingBudgetPercent(slo, samples);
  const rules = burnWindows.map((rule) => evaluateWindowRule(slo, rule, samples));
  const breaches = rules
    .filter((ruleEval) => ruleEval.breached)
    .map((ruleEval) => toBreach(slo, ruleEval, remainingBudgetPercent, evaluatedAtIso));

  let highestSeverity: BurnSeverity | null = null;
  for (const breach of breaches) {
    highestSeverity = pickHigherSeverity(highestSeverity, breach.severity);
  }

  if (breaches.length > 0) {
    log.warn(
      {
        sloId: slo.id,
        sliType: slo.sliType,
        breachCount: breaches.length,
        highestSeverity,
        remainingBudgetPercent,
      },
      'SLO burn-rate threshold breached'
    );
  } else {
    log.info(
      {
        sloId: slo.id,
        sliType: slo.sliType,
        breachCount: 0,
        remainingBudgetPercent,
      },
      'SLO burn-rate evaluation clean'
    );
  }

  return {
    enabled: true,
    sloId: slo.id,
    sliType: slo.sliType,
    target: slo.target,
    errorBudget: slo.errorBudget,
    remainingBudgetPercent,
    highestSeverity,
    rules,
    breaches,
    evaluatedAtIso,
  };
}

/**
 * Evaluates all 6 production SLIs in a validated SLO catalog.
 * Guaranteed NOOP with empty alerts when `SRE_BURN_RATE_ALERTS` is off.
 */
export function evaluateAllSlos(
  catalog: SloCatalog,
  samplesBySlo: Readonly<Partial<Record<SloId, SloWindowSamples>>>,
  options: EvaluateSloBurnOptions = {}
): AllSlosBurnEvaluation {
  const evaluatedAtIso = resolveEvaluatedAtIso(options.nowMs);
  if (!isSloBurnAlertsEnabled(options.env)) {
    return {
      enabled: false,
      catalogVersion: catalog.version,
      highestSeverity: null,
      evaluations: [],
      breaches: [],
      evaluatedAtIso,
    };
  }

  const evaluations = catalog.slos.map((slo) =>
    evaluateSloBurn(slo, catalog.burnWindows, samplesBySlo[slo.id] ?? {}, options)
  );
  const breaches = evaluations
    .flatMap((evaluation) => evaluation.breaches)
    .sort((a, b) => {
      const severityDelta = SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity];
      return severityDelta !== 0 ? severityDelta : b.burnRateThreshold - a.burnRateThreshold;
    });

  let highestSeverity: BurnSeverity | null = null;
  for (const evaluation of evaluations) {
    highestSeverity = pickHigherSeverity(highestSeverity, evaluation.highestSeverity);
  }

  log.info(
    {
      catalogVersion: catalog.version,
      sloCount: evaluations.length,
      breachCount: breaches.length,
      highestSeverity,
    },
    'Completed fleet SLO burn-rate evaluation'
  );

  return {
    enabled: true,
    catalogVersion: catalog.version,
    highestSeverity,
    evaluations,
    breaches,
    evaluatedAtIso,
  };
}
