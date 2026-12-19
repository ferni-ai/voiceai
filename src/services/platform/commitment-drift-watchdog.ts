/**
 * Conversational Commitment & Promise Drift Watchdog.
 *
 * Pure L2/L3 closed-loop accountability engine auditing open promises made by
 * the companion or caller against durable workflow execution states, detecting
 * silent promise drift and SLA breach risk before the caller notices, and
 * emitting deterministic recovery directives.
 *
 * Zero vendor SDKs, zero network I/O, zero PII logging.
 *
 * @module services/platform/commitment-drift-watchdog
 */

type CommitmentOwner = 'assistant' | 'caller';
type WorkflowExecutionStatus = 'unscheduled' | 'queued' | 'running' | 'completed' | 'failed';
type DriftRiskTier = 'healthy' | 'at_risk' | 'breached';
type WatchdogAction =
  | 'no_action'
  | 'schedule_durable_workflow'
  | 'retry_failed_workflow'
  | 'proactive_status_checkin'
  | 'apologize_and_reschedule';

export interface TrackedCommitment {
  readonly commitmentId: string;
  readonly owner: CommitmentOwner;
  /** Epoch milliseconds when the promise was made. */
  readonly promisedAtMs: number;
  /** Epoch milliseconds when fulfillment is due. */
  readonly dueAtMs: number;
  /** Current durable workflow status backing this promise. */
  readonly workflowStatus: WorkflowExecutionStatus;
  /** Number of durable workflow execution attempts so far. */
  readonly workflowAttempts: number;
  /** True when the caller has already received a proactive status update. */
  readonly callerNotifiedOfDelay: boolean;
  /** Importance weight in [0, 1] (e.g., medication/deadline > casual reminder). */
  readonly criticality: number;
}

export interface CommitmentWatchdogPolicy {
  /** Fraction of elapsed SLA window before proactive at-risk warning triggers. */
  readonly warningElapsedRatio: number;
  /** Max durable workflow retry attempts before escalating to caller reschedule. */
  readonly maxWorkflowRetries: number;
  /** Grace period after dueAtMs before marking SLA breached (ms). */
  readonly breachGraceMs: number;
}

interface CommitmentAuditItem {
  readonly commitmentId: string;
  readonly riskTier: DriftRiskTier;
  readonly action: WatchdogAction;
  readonly slaElapsedRatio: number;
  readonly overdueMs: number;
  readonly reasonCodes: readonly string[];
}

export interface CommitmentWatchdogReport {
  readonly evaluatedAtMs: number;
  readonly totalAudited: number;
  readonly healthyCount: number;
  readonly atRiskCount: number;
  readonly breachedCount: number;
  readonly reliabilityScore: number;
  readonly items: readonly CommitmentAuditItem[];
}

export const DEFAULT_COMMITMENT_WATCHDOG_POLICY: CommitmentWatchdogPolicy = {
  warningElapsedRatio: 0.75,
  maxWorkflowRetries: 3,
  breachGraceMs: 5 * 60 * 1000,
};

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function computeSlaElapsedRatio(commitment: TrackedCommitment, nowMs: number): number {
  const span = Math.max(1, commitment.dueAtMs - commitment.promisedAtMs);
  return round2(Math.max(0, (nowMs - commitment.promisedAtMs) / span));
}

function makeAuditItem(
  commitmentId: string,
  riskTier: DriftRiskTier,
  action: WatchdogAction,
  timing: { slaElapsedRatio: number; overdueMs: number },
  reasonCodes: string[]
): CommitmentAuditItem {
  return {
    commitmentId,
    riskTier,
    action,
    slaElapsedRatio: timing.slaElapsedRatio,
    overdueMs: timing.overdueMs,
    reasonCodes,
  };
}

function evaluateSingleCommitment(
  commitment: TrackedCommitment,
  nowMs: number,
  policy: CommitmentWatchdogPolicy
): CommitmentAuditItem {
  const slaElapsedRatio = computeSlaElapsedRatio(commitment, nowMs);
  const overdueMs = Math.max(0, nowMs - commitment.dueAtMs);
  const timing = { slaElapsedRatio, overdueMs };

  if (commitment.workflowStatus === 'completed') {
    return makeAuditItem(
      commitment.commitmentId,
      'healthy',
      'no_action',
      { slaElapsedRatio, overdueMs: 0 },
      []
    );
  }

  const isBreached = overdueMs > policy.breachGraceMs;
  if (isBreached) {
    const reasons = ['SLA_BREACHED'];
    if (commitment.workflowStatus === 'failed') reasons.push('WORKFLOW_FAILED');
    if (commitment.workflowStatus === 'unscheduled') reasons.push('MISSING_DURABLE_WORKFLOW');
    const action: WatchdogAction =
      commitment.owner === 'assistant' ? 'apologize_and_reschedule' : 'proactive_status_checkin';
    return makeAuditItem(commitment.commitmentId, 'breached', action, timing, reasons);
  }

  if (commitment.workflowStatus === 'failed') {
    const canRetry = commitment.workflowAttempts < policy.maxWorkflowRetries;
    return makeAuditItem(
      commitment.commitmentId,
      'at_risk',
      canRetry ? 'retry_failed_workflow' : 'apologize_and_reschedule',
      timing,
      canRetry ? ['WORKFLOW_FAILED_RETRYABLE'] : ['WORKFLOW_RETRIES_EXHAUSTED']
    );
  }

  if (commitment.owner === 'assistant' && commitment.workflowStatus === 'unscheduled') {
    return makeAuditItem(commitment.commitmentId, 'at_risk', 'schedule_durable_workflow', timing, [
      'UNSCHEDULED_ASSISTANT_PROMISE',
    ]);
  }

  const nearDeadline = slaElapsedRatio >= policy.warningElapsedRatio;
  if (nearDeadline && !commitment.callerNotifiedOfDelay) {
    return makeAuditItem(commitment.commitmentId, 'at_risk', 'proactive_status_checkin', timing, [
      'APPROACHING_SLA_DEADLINE',
    ]);
  }

  return makeAuditItem(commitment.commitmentId, 'healthy', 'no_action', timing, []);
}

/**
 * Audits a batch of active conversational commitments against durable workflow
 * state and emits deterministic drift-prevention & repair directives.
 */
export function auditCommitmentDrift(
  commitments: readonly TrackedCommitment[],
  nowMs: number,
  policy: CommitmentWatchdogPolicy = DEFAULT_COMMITMENT_WATCHDOG_POLICY
): CommitmentWatchdogReport {
  const items = commitments.map((item) => evaluateSingleCommitment(item, nowMs, policy));
  let healthyCount = 0;
  let atRiskCount = 0;
  let breachedCount = 0;

  for (const item of items) {
    if (item.riskTier === 'healthy') healthyCount++;
    else if (item.riskTier === 'at_risk') atRiskCount++;
    else breachedCount++;
  }

  const totalAudited = items.length;
  const weightedHealthy = healthyCount + atRiskCount * 0.5;
  const reliabilityScore =
    totalAudited === 0 ? 100 : round2((weightedHealthy / totalAudited) * 100);

  return {
    evaluatedAtMs: nowMs,
    totalAudited,
    healthyCount,
    atRiskCount,
    breachedCount,
    reliabilityScore,
    items,
  };
}
