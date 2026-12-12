/**
 * Alert deduplication (`AlertIncidents`) and escalation (`opsAlert`) helpers
 * plus shared SLI result constructors for `burn-rate-service.ts`.
 *
 * Strictly zero PII in all alert payloads and records.
 *
 * @module services/sre/burn-rate-alerts
 */
import { createLogger } from '../../utils/safe-logger.js';

import type {
  SloBurnBreach,
  SloBurnEvaluation,
  WindowRuleEvaluation,
} from '../../observability/slo/burn-rate-engine.js';
import type {
  BurnRuleId,
  BurnSeverity,
  SliType,
  SloId,
  SloTarget,
} from '../../observability/slo/slo-catalog.js';
import type { AlertIncidents } from '../analytics/call-quality-incidents.js';

const log = createLogger({ module: 'sre-burn-rate-service' });

type SliStatus = 'ok' | 'breached' | 'data_unavailable';

export interface SliEvaluationResult {
  readonly sloId: SloId;
  readonly title: string;
  readonly sliType: SliType;
  readonly source: string;
  readonly status: SliStatus;
  readonly reason: string | null;
  readonly target: number;
  readonly errorBudget: number;
  readonly remainingBudgetPercent: number | null;
  readonly highestSeverity: BurnSeverity | null;
  readonly rules: readonly WindowRuleEvaluation[];
  readonly breaches: readonly SloBurnBreach[];
  readonly evaluatedAtIso: string;
}

export interface BurnEscalationRecord {
  readonly alertKey: string;
  readonly sloId: SloId;
  readonly kind: 'breach' | 'data_unavailable';
  readonly ruleId: BurnRuleId | null;
  readonly severity: BurnSeverity;
  readonly escalated: boolean;
}

export type EscalateFn = (
  key: string,
  summary: string,
  details?: Record<string, unknown>,
  now?: number
) => boolean;

export interface DispatchEscalationsInput {
  readonly slos: readonly SliEvaluationResult[];
  readonly breaches: readonly SloBurnBreach[];
  readonly incidents: AlertIncidents;
  readonly escalate: EscalateFn;
  readonly now: number;
  readonly cooldownMs: number;
}

function baseSliFields(
  slo: SloTarget
): Pick<SliEvaluationResult, 'sloId' | 'title' | 'sliType' | 'source' | 'target' | 'errorBudget'> {
  return {
    sloId: slo.id,
    title: slo.title,
    sliType: slo.sliType,
    source: slo.source,
    target: slo.target,
    errorBudget: slo.errorBudget,
  };
}

export function toSliResult(slo: SloTarget, ev: SloBurnEvaluation): SliEvaluationResult {
  return {
    ...baseSliFields(slo),
    status: ev.breaches.length > 0 ? 'breached' : 'ok',
    reason: null,
    remainingBudgetPercent: ev.remainingBudgetPercent,
    highestSeverity: ev.highestSeverity,
    rules: ev.rules,
    breaches: ev.breaches,
    evaluatedAtIso: ev.evaluatedAtIso,
  };
}

export function toUnavailableResult(
  slo: SloTarget,
  reason: string,
  evaluatedAtIso: string
): SliEvaluationResult {
  return {
    ...baseSliFields(slo),
    status: 'data_unavailable',
    reason,
    remainingBudgetPercent: null,
    highestSeverity: null,
    rules: [],
    breaches: [],
    evaluatedAtIso,
  };
}

function sendIfDue(
  ctx: DispatchEscalationsInput,
  alertKey: string,
  summary: string,
  details: Record<string, unknown>
): boolean {
  const due = ctx.incidents.shouldSend(alertKey, ctx.now, ctx.cooldownMs);
  if (due) {
    ctx.escalate(alertKey, summary, details, ctx.now);
    ctx.incidents.record(alertKey, ctx.now, { status: 'delivered', via: 'ops' }, log);
  }
  return due;
}

export function dispatchEscalations(
  input: DispatchEscalationsInput
): readonly BurnEscalationRecord[] {
  const escalations: BurnEscalationRecord[] = [];
  input.incidents.beginCheck();

  for (const b of input.breaches) {
    const alertKey = `slo-burn:${b.sloId}:${b.ruleId}`;
    const escalated = sendIfDue(
      input,
      alertKey,
      `SLO ${b.sloId} breached ${b.ruleId} (${b.severity})`,
      {
        sloId: b.sloId,
        sliType: b.sliType,
        ruleId: b.ruleId,
        severity: b.severity,
        shortWindow: b.shortWindow,
        longWindow: b.longWindow,
        shortBurnRate: b.shortBurnRate,
        longBurnRate: b.longBurnRate,
        remainingBudgetPercent: b.remainingBudgetPercent,
      }
    );
    escalations.push({
      alertKey,
      sloId: b.sloId,
      kind: 'breach',
      ruleId: b.ruleId,
      severity: b.severity,
      escalated,
    });
  }

  for (const entry of input.slos) {
    if (entry.status !== 'data_unavailable') continue;
    const alertKey = `slo-data-unavailable:${entry.sloId}`;
    const escalated = sendIfDue(
      input,
      alertKey,
      `SLO ${entry.sloId} observability data unavailable`,
      {
        sloId: entry.sloId,
        source: entry.source,
        status: 'data_unavailable',
        reason: entry.reason,
      }
    );
    escalations.push({
      alertKey,
      sloId: entry.sloId,
      kind: 'data_unavailable',
      ruleId: null,
      severity: 'ticket',
      escalated,
    });
  }

  input.incidents.endCheck();
  return escalations;
}
