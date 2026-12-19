/**
 * Counterfactual Tool-Plan Dry-Run & Blast-Radius Simulator.
 *
 * Pure L2/L3 pre-flight policy simulator that evaluates a multi-step tool plan
 * BEFORE any side effect executes. Quantifies financial impact, external
 * audience reach, irreversibility, data sensitivity, and downstream cascade
 * amplification to determine the required ActionGate approval mode and generate
 * a concise voice-ready pre-flight preview.
 *
 * Zero vendor SDKs, zero network I/O, zero PII logging.
 *
 * @module services/platform/tool-plan-blast-radius
 */

type ToolStepRiskTier = 'T0' | 'T1' | 'T2' | 'T3';

type ApprovalMode =
  | 'auto_execute'
  | 'single_confirmation'
  | 'explicit_stepwise_approval'
  | 'blocked_policy_violation';

type BlastRadiusSeverity = 'low' | 'moderate' | 'high' | 'critical';

export interface PlannedToolStep {
  readonly stepId: string;
  readonly toolName: string;
  readonly summary: string;
  readonly riskTier: ToolStepRiskTier;
  readonly reversible: boolean;
  readonly externalRecipientsCount: number;
  readonly financialImpactUsd: number;
  readonly touchesSensitiveData: boolean;
  readonly dependsOnStepIds?: readonly string[];
  readonly bypassesActionGate?: boolean;
}

export interface BlastRadiusPolicy {
  readonly autoExecuteMaxScore: number;
  readonly singleConfirmMaxScore: number;
  readonly maxSingleConfirmFinancialUsd: number;
  readonly maxSingleConfirmRecipients: number;
  readonly criticalFinancialUsd: number;
  readonly criticalRecipientsCount: number;
  readonly cascadeMultiplierPerUnsafeDep: number;
}

interface StepRiskBreakdown {
  readonly stepId: string;
  readonly toolName: string;
  readonly baseScore: number;
  readonly cascadeAmplifier: number;
  readonly effectiveScore: number;
  readonly flags: readonly string[];
}

export interface BlastRadiusSimulationResult {
  readonly planId: string;
  readonly totalSteps: number;
  readonly aggregateScore: number;
  readonly severity: BlastRadiusSeverity;
  readonly approvalMode: ApprovalMode;
  readonly totalFinancialImpactUsd: number;
  readonly totalExternalRecipients: number;
  readonly irreversibleStepIds: readonly string[];
  readonly policyViolationStepIds: readonly string[];
  readonly stepBreakdowns: readonly StepRiskBreakdown[];
  readonly voicePreview: string;
}

export const DEFAULT_BLAST_RADIUS_POLICY: BlastRadiusPolicy = {
  autoExecuteMaxScore: 20,
  singleConfirmMaxScore: 55,
  maxSingleConfirmFinancialUsd: 250,
  maxSingleConfirmRecipients: 3,
  criticalFinancialUsd: 1_000,
  criticalRecipientsCount: 10,
  cascadeMultiplierPerUnsafeDep: 0.25,
};

const TIER_BASE_WEIGHT: Record<ToolStepRiskTier, number> = {
  T0: 0,
  T1: 18,
  T2: 40,
  T3: 70,
};

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function clamp100(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(100, Math.max(0, value));
}

function computeStepBaseScore(step: PlannedToolStep): { score: number; flags: string[] } {
  const flags: string[] = [];
  let score = TIER_BASE_WEIGHT[step.riskTier];

  if (!step.reversible) {
    score += 22;
    flags.push('IRREVERSIBLE');
  }
  if (step.externalRecipientsCount > 0) {
    score += Math.min(30, step.externalRecipientsCount * 8);
    flags.push(`EXTERNAL_AUDIENCE_${step.externalRecipientsCount}`);
  }
  if (step.financialImpactUsd > 0) {
    score += Math.min(35, Math.log10(step.financialImpactUsd + 1) * 12);
    flags.push('FINANCIAL_IMPACT');
  }
  if (step.touchesSensitiveData) {
    score += 15;
    flags.push('SENSITIVE_DATA');
  }
  if (step.bypassesActionGate === true) {
    flags.push('ACTION_GATE_BYPASS_BLOCKED');
  }

  return { score: round2(clamp100(score)), flags };
}

function classifySeverity(
  aggregateScore: number,
  totalFinancialUsd: number,
  totalRecipients: number,
  policy: BlastRadiusPolicy
): BlastRadiusSeverity {
  if (
    aggregateScore >= 80 ||
    totalFinancialUsd >= policy.criticalFinancialUsd ||
    totalRecipients >= policy.criticalRecipientsCount
  ) {
    return 'critical';
  }
  if (aggregateScore >= 55) return 'high';
  if (aggregateScore >= 25) return 'moderate';
  return 'low';
}

function determineApprovalMode(params: {
  readonly aggregateScore: number;
  readonly totalFinancialUsd: number;
  readonly totalRecipients: number;
  readonly irreversibleCount: number;
  readonly violationCount: number;
  readonly policy: BlastRadiusPolicy;
}): ApprovalMode {
  if (params.violationCount > 0) return 'blocked_policy_violation';

  const exceedsSingleConfirm =
    params.aggregateScore > params.policy.singleConfirmMaxScore ||
    params.totalFinancialUsd > params.policy.maxSingleConfirmFinancialUsd ||
    params.totalRecipients > params.policy.maxSingleConfirmRecipients;

  if (exceedsSingleConfirm) return 'explicit_stepwise_approval';

  const canAutoExecute =
    params.aggregateScore <= params.policy.autoExecuteMaxScore &&
    params.irreversibleCount === 0 &&
    params.totalFinancialUsd === 0 &&
    params.totalRecipients === 0;

  return canAutoExecute ? 'auto_execute' : 'single_confirmation';
}

function buildVoicePreview(params: {
  readonly approvalMode: ApprovalMode;
  readonly totalSteps: number;
  readonly irreversibleCount: number;
  readonly totalRecipients: number;
  readonly totalFinancialUsd: number;
}): string {
  if (params.approvalMode === 'blocked_policy_violation') {
    return 'Blocked: this plan includes a step that bypasses ActionGate safety checks.';
  }
  if (params.approvalMode === 'auto_execute') {
    return `Safe to run ${params.totalSteps} read-only or reversible step(s) automatically.`;
  }
  const parts: string[] = [`Plan has ${params.totalSteps} step(s)`];
  if (params.irreversibleCount > 0) parts.push(`${params.irreversibleCount} irreversible`);
  if (params.totalRecipients > 0) parts.push(`${params.totalRecipients} external recipient(s)`);
  if (params.totalFinancialUsd > 0) parts.push(`$${round2(params.totalFinancialUsd)} impact`);
  const ask =
    params.approvalMode === 'explicit_stepwise_approval'
      ? 'Review each step before I run it?'
      : 'Want me to go ahead?';
  return `${parts.join(', ')}. ${ask}`;
}

/**
 * Simulates a proposed multi-step tool execution plan and returns a
 * deterministic blast-radius assessment and ActionGate approval decision.
 */
export function simulateToolPlanBlastRadius(
  planId: string,
  steps: readonly PlannedToolStep[],
  policy: BlastRadiusPolicy = DEFAULT_BLAST_RADIUS_POLICY
): BlastRadiusSimulationResult {
  const unsafeStepIds = new Set<string>();
  const irreversibleStepIds: string[] = [];
  const policyViolationStepIds: string[] = [];
  const stepBreakdowns: StepRiskBreakdown[] = [];

  let totalFinancialImpactUsd = 0;
  let totalExternalRecipients = 0;
  let maxEffectiveScore = 0;
  let scoreSum = 0;

  for (const step of steps) {
    const { score: baseScore, flags } = computeStepBaseScore(step);
    const unsafeDeps = (step.dependsOnStepIds ?? []).filter((id) => unsafeStepIds.has(id)).length;
    const cascadeAmplifier = round2(1 + unsafeDeps * policy.cascadeMultiplierPerUnsafeDep);
    const effectiveScore = round2(clamp100(baseScore * cascadeAmplifier));

    if (!step.reversible || step.riskTier === 'T2' || step.riskTier === 'T3') {
      unsafeStepIds.add(step.stepId);
    }
    if (!step.reversible) irreversibleStepIds.push(step.stepId);
    if (step.bypassesActionGate === true) policyViolationStepIds.push(step.stepId);

    totalFinancialImpactUsd += Math.max(0, step.financialImpactUsd);
    totalExternalRecipients += Math.max(0, step.externalRecipientsCount);
    maxEffectiveScore = Math.max(maxEffectiveScore, effectiveScore);
    scoreSum += effectiveScore;

    stepBreakdowns.push({
      stepId: step.stepId,
      toolName: step.toolName,
      baseScore,
      cascadeAmplifier,
      effectiveScore,
      flags,
    });
  }

  const cumulativeBonus = steps.length > 1 ? Math.min(20, (scoreSum - maxEffectiveScore) * 0.2) : 0;
  const aggregateScore = round2(clamp100(maxEffectiveScore + cumulativeBonus));
  const roundedFinancial = round2(totalFinancialImpactUsd);

  const severity = classifySeverity(
    aggregateScore,
    roundedFinancial,
    totalExternalRecipients,
    policy
  );
  const approvalMode = determineApprovalMode({
    aggregateScore,
    totalFinancialUsd: roundedFinancial,
    totalRecipients: totalExternalRecipients,
    irreversibleCount: irreversibleStepIds.length,
    violationCount: policyViolationStepIds.length,
    policy,
  });

  return {
    planId,
    totalSteps: steps.length,
    aggregateScore,
    severity,
    approvalMode,
    totalFinancialImpactUsd: roundedFinancial,
    totalExternalRecipients,
    irreversibleStepIds,
    policyViolationStepIds,
    stepBreakdowns,
    voicePreview: buildVoicePreview({
      approvalMode,
      totalSteps: steps.length,
      irreversibleCount: irreversibleStepIds.length,
      totalRecipients: totalExternalRecipients,
      totalFinancialUsd: roundedFinancial,
    }),
  };
}
