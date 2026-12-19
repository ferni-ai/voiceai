/**
 * Durable Multi-Step Errand Workflow State Machine.
 *
 * Pure, deterministic, checkpointable workflow engine with idempotency-keyed
 * step ledgers, ActionGate autonomy-tier approval pauses (T2/T3 fail-closed),
 * bounded retries, and LIFO compensation rollback for reversible steps.
 *
 * @module services/workflows/durable-errand-engine
 */

export type ErrandAutonomyTier = 'T0_READ' | 'T1_REVERSIBLE' | 'T2_EXTERNAL_COMM' | 'T3_FINANCIAL';

type ErrandWorkflowStatus =
  | 'pending'
  | 'awaiting_approval'
  | 'executing'
  | 'compensating'
  | 'completed'
  | 'failed'
  | 'compensated';

type ErrandStepStatus = 'pending' | 'awaiting_approval' | 'completed' | 'failed' | 'compensated';

export interface ErrandStepSpec {
  readonly stepId: string;
  readonly action: string;
  readonly tier: ErrandAutonomyTier;
  readonly reversible: boolean;
  readonly idempotencyKey: string;
  readonly maxRetries?: number;
  readonly compensationAction?: string;
}

interface ErrandStepRecord {
  readonly stepId: string;
  readonly action: string;
  readonly tier: ErrandAutonomyTier;
  readonly reversible: boolean;
  readonly idempotencyKey: string;
  readonly status: ErrandStepStatus;
  readonly attempts: number;
  readonly maxRetries: number;
  readonly approvalToken?: string;
  readonly compensationAction?: string;
  readonly lastError?: string;
}

export interface ErrandWorkflowCheckpoint {
  readonly workflowId: string;
  readonly status: ErrandWorkflowStatus;
  readonly currentStepIndex: number;
  readonly steps: readonly ErrandStepRecord[];
  readonly version: number;
}

export interface ErrandStepOutcome {
  readonly stepId: string;
  readonly idempotencyKey: string;
  readonly ok: boolean;
  readonly approvalToken?: string;
  readonly error?: string;
}

interface ErrandAdvanceResult {
  readonly checkpoint: ErrandWorkflowCheckpoint;
  readonly nextExecutableStep: ErrandStepRecord | null;
  readonly requiresApprovalForStep: ErrandStepRecord | null;
  readonly compensationQueue: readonly ErrandStepRecord[];
}

function tierRequiresApproval(tier: ErrandAutonomyTier): boolean {
  return tier === 'T2_EXTERNAL_COMM' || tier === 'T3_FINANCIAL';
}

export function createErrandWorkflow(
  workflowId: string,
  specs: readonly ErrandStepSpec[]
): ErrandWorkflowCheckpoint {
  const steps: ErrandStepRecord[] = specs.map((spec) => ({
    stepId: spec.stepId,
    action: spec.action,
    tier: spec.tier,
    reversible: spec.reversible,
    idempotencyKey: spec.idempotencyKey,
    status: 'pending',
    attempts: 0,
    maxRetries: Math.max(1, Math.min(5, spec.maxRetries ?? 2)),
    ...(spec.compensationAction ? { compensationAction: spec.compensationAction } : {}),
  }));

  return {
    workflowId,
    status: steps.length === 0 ? 'completed' : 'pending',
    currentStepIndex: 0,
    steps,
    version: 1,
  };
}

function buildCompensationQueue(steps: readonly ErrandStepRecord[]): ErrandStepRecord[] {
  const queue: ErrandStepRecord[] = [];
  for (let i = steps.length - 1; i >= 0; i--) {
    const s = steps[i];
    if (s.status === 'completed' && s.reversible) {
      queue.push(s);
    }
  }
  return queue;
}

function findNextIndex(steps: readonly ErrandStepRecord[]): number {
  return steps.findIndex((s) => s.status === 'pending' || s.status === 'awaiting_approval');
}

function applyStepOutcome(
  steps: ErrandStepRecord[],
  outcome: ErrandStepOutcome
): { failedPermanently: boolean } {
  const idx = steps.findIndex(
    (s) => s.stepId === outcome.stepId && s.idempotencyKey === outcome.idempotencyKey
  );
  if (idx < 0) return { failedPermanently: false };
  const current = steps[idx];
  if (current.status === 'completed' || current.status === 'compensated') {
    return { failedPermanently: false };
  }

  if (tierRequiresApproval(current.tier) && !current.approvalToken && !outcome.approvalToken) {
    steps[idx] = { ...current, status: 'awaiting_approval' };
    return { failedPermanently: false };
  }

  const approvalToken = outcome.approvalToken ?? current.approvalToken;
  if (outcome.ok) {
    steps[idx] = {
      ...current,
      status: 'completed',
      attempts: current.attempts + 1,
      ...(approvalToken ? { approvalToken } : {}),
    };
    return { failedPermanently: false };
  }

  const attempts = current.attempts + 1;
  const exhausted = attempts >= current.maxRetries;
  steps[idx] = {
    ...current,
    status: exhausted ? 'failed' : 'pending',
    attempts,
    ...(approvalToken ? { approvalToken } : {}),
    lastError: outcome.error ?? 'step_execution_failed',
  };
  return { failedPermanently: exhausted };
}

/**
 * Deterministically advance a checkpointed errand workflow given an optional
 * step outcome or approval token, enforcing fail-closed T2/T3 pauses and LIFO
 * rollback scheduling on permanent failure.
 */
export function advanceErrandWorkflow(
  checkpoint: ErrandWorkflowCheckpoint,
  outcome?: ErrandStepOutcome
): ErrandAdvanceResult {
  const steps = checkpoint.steps.map((s) => ({ ...s }));
  const { failedPermanently } = outcome
    ? applyStepOutcome(steps, outcome)
    : { failedPermanently: false };

  if (failedPermanently) {
    const compensationQueue = buildCompensationQueue(steps);
    const status: ErrandWorkflowStatus = compensationQueue.length > 0 ? 'compensating' : 'failed';
    return {
      checkpoint: {
        ...checkpoint,
        status,
        steps,
        version: checkpoint.version + 1,
      },
      nextExecutableStep: null,
      requiresApprovalForStep: null,
      compensationQueue,
    };
  }

  const nextIdx = findNextIndex(steps);
  if (nextIdx < 0) {
    return {
      checkpoint: {
        ...checkpoint,
        status: 'completed',
        currentStepIndex: steps.length,
        steps,
        version: checkpoint.version + 1,
      },
      nextExecutableStep: null,
      requiresApprovalForStep: null,
      compensationQueue: [],
    };
  }

  const nextStep = steps[nextIdx];
  if (tierRequiresApproval(nextStep.tier) && !nextStep.approvalToken) {
    steps[nextIdx] = { ...nextStep, status: 'awaiting_approval' };
    return {
      checkpoint: {
        ...checkpoint,
        status: 'awaiting_approval',
        currentStepIndex: nextIdx,
        steps,
        version: checkpoint.version + 1,
      },
      nextExecutableStep: null,
      requiresApprovalForStep: steps[nextIdx],
      compensationQueue: [],
    };
  }

  return {
    checkpoint: {
      ...checkpoint,
      status: 'executing',
      currentStepIndex: nextIdx,
      steps,
      version: checkpoint.version + 1,
    },
    nextExecutableStep: steps[nextIdx],
    requiresApprovalForStep: null,
    compensationQueue: [],
  };
}

/** Mark reversible steps compensated during rollback. */
export function markStepsCompensated(
  checkpoint: ErrandWorkflowCheckpoint,
  compensatedStepIds: readonly string[]
): ErrandWorkflowCheckpoint {
  const doneSet = new Set(compensatedStepIds);
  const steps = checkpoint.steps.map((s) =>
    doneSet.has(s.stepId) && s.status === 'completed' && s.reversible
      ? { ...s, status: 'compensated' as const }
      : s
  );
  const remaining = buildCompensationQueue(steps);
  return {
    ...checkpoint,
    status: remaining.length === 0 ? 'compensated' : 'compensating',
    steps,
    version: checkpoint.version + 1,
  };
}
