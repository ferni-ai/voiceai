/**
 * Durable Multi-Step Follow-Through Workflow State Machine & DAG Planner.
 *
 * Replaces cron-polled Firestore flags with a deterministic Cloud Workflows /
 * Temporal-compatible execution plan: validates DAG acyclicity, computes
 * topological execution waves, derives SHA-256 idempotency keys per step,
 * plans saga rollback/compensation order on failure, and calculates checkpoint
 * resume points.
 *
 * @module services/platform/durable-workflow-planner
 */

import { createHash } from 'crypto';

export interface WorkflowStepSpec {
  readonly stepId: string;
  readonly actionType: string;
  readonly dependsOn: readonly string[];
  readonly maxRetries: number;
  readonly timeoutMs: number;
  readonly compensationAction?: string;
}

export interface DurableWorkflowInput {
  readonly workflowId: string;
  readonly runId: string;
  readonly steps: readonly WorkflowStepSpec[];
  readonly completedStepIds?: readonly string[];
  readonly failedStepId?: string;
}

interface PlannedStepExecution {
  readonly stepId: string;
  readonly actionType: string;
  readonly waveIndex: number;
  readonly idempotencyKey: string;
  readonly retryBudgetMs: number;
  readonly status: 'completed' | 'pending' | 'failed' | 'blocked';
}

interface DurableWorkflowPlan {
  readonly workflowId: string;
  readonly runId: string;
  readonly validDag: boolean;
  readonly validationErrors: readonly string[];
  readonly executionWaves: ReadonlyArray<readonly string[]>;
  readonly stepPlans: readonly PlannedStepExecution[];
  readonly nextRunnableStepIds: readonly string[];
  readonly compensationSequence: readonly string[];
  readonly totalRetryBudgetMs: number;
  readonly verdict: 'ready_to_execute' | 'completed' | 'compensate_and_abort' | 'invalid_dag';
}

function deriveIdempotencyKey(workflowId: string, runId: string, stepId: string): string {
  return createHash('sha256').update(`${workflowId}:${runId}:${stepId}`).digest('hex').slice(0, 24);
}

function computeRetryBudgetMs(step: WorkflowStepSpec): number {
  const retries = Math.max(0, Math.min(8, Math.floor(step.maxRetries)));
  const baseTimeout = Math.max(500, step.timeoutMs);
  let backoffMs = 0;
  for (let attempt = 1; attempt <= retries; attempt += 1) {
    backoffMs += Math.min(30_000, 1000 * 2 ** (attempt - 1));
  }
  return baseTimeout * (retries + 1) + backoffMs;
}

function indexWorkflowGraph(
  steps: readonly WorkflowStepSpec[],
  errors: string[]
): {
  stepMap: Map<string, WorkflowStepSpec>;
  inDegree: Map<string, number>;
  dependents: Map<string, string[]>;
} {
  const stepMap = new Map<string, WorkflowStepSpec>();
  const inDegree = new Map<string, number>();
  const dependents = new Map<string, string[]>();

  for (const s of steps) {
    if (stepMap.has(s.stepId)) errors.push(`duplicate_step_id:${s.stepId}`);
    stepMap.set(s.stepId, s);
    inDegree.set(s.stepId, 0);
    dependents.set(s.stepId, []);
  }

  for (const s of steps) {
    for (const dep of s.dependsOn) {
      if (!stepMap.has(dep)) {
        errors.push(`unknown_dependency:${s.stepId}->${dep}`);
        continue;
      }
      inDegree.set(s.stepId, (inDegree.get(s.stepId) ?? 0) + 1);
      dependents.get(dep)?.push(s.stepId);
    }
  }

  return { stepMap, inDegree, dependents };
}

function buildTopologicalWaves(
  steps: readonly WorkflowStepSpec[],
  errors: string[]
): { waves: string[][]; waveByStep: Map<string, number> } {
  const { stepMap, inDegree, dependents } = indexWorkflowGraph(steps, errors);
  const waves: string[][] = [];
  const waveByStep = new Map<string, number>();
  let frontier = steps.filter((s) => (inDegree.get(s.stepId) ?? 0) === 0).map((s) => s.stepId);
  let visited = 0;

  while (frontier.length > 0) {
    const waveIdx = waves.length;
    waves.push(frontier);
    const nextFrontier: string[] = [];
    for (const id of frontier) {
      visited += 1;
      waveByStep.set(id, waveIdx);
      for (const child of dependents.get(id) ?? []) {
        const remaining = (inDegree.get(child) ?? 0) - 1;
        inDegree.set(child, remaining);
        if (remaining === 0) nextFrontier.push(child);
      }
    }
    frontier = nextFrontier;
  }

  if (visited < stepMap.size) {
    errors.push('cycle_detected_in_workflow_dag');
  }
  return { waves, waveByStep };
}

function resolveStepStatus(
  step: WorkflowStepSpec,
  completedSet: ReadonlySet<string>,
  failedId: string | undefined,
  validDag: boolean
): PlannedStepExecution['status'] {
  if (failedId === step.stepId) return 'failed';
  if (completedSet.has(step.stepId)) return 'completed';
  const depsSatisfied = step.dependsOn.every((dep) => completedSet.has(dep));
  if (validDag && failedId === undefined && depsSatisfied) return 'pending';
  return 'blocked';
}

function buildCompensationSequence(
  steps: readonly WorkflowStepSpec[],
  waves: ReadonlyArray<readonly string[]>,
  completedSet: ReadonlySet<string>,
  failedId: string | undefined
): string[] {
  if (failedId === undefined) return [];
  const byId = new Map(steps.map((s) => [s.stepId, s]));
  const completedOrdered = waves
    .flat()
    .filter((id) => completedSet.has(id))
    .reverse();

  const sequence: string[] = [];
  for (const id of completedOrdered) {
    const comp = byId.get(id)?.compensationAction;
    if (comp !== undefined && comp !== '') {
      sequence.push(`${id}:${comp}`);
    }
  }
  return sequence;
}

export function planDurableWorkflow(input: DurableWorkflowInput): DurableWorkflowPlan {
  const validationErrors: string[] = [];
  const { waves, waveByStep } = buildTopologicalWaves(input.steps, validationErrors);
  const validDag = validationErrors.length === 0;
  const completedSet = new Set(input.completedStepIds ?? []);
  const failedId = input.failedStepId;

  const stepPlans: PlannedStepExecution[] = [];
  const nextRunnableStepIds: string[] = [];
  let totalRetryBudgetMs = 0;

  for (const step of input.steps) {
    const retryBudgetMs = computeRetryBudgetMs(step);
    totalRetryBudgetMs += retryBudgetMs;
    const status = resolveStepStatus(step, completedSet, failedId, validDag);
    if (status === 'pending') nextRunnableStepIds.push(step.stepId);

    stepPlans.push({
      stepId: step.stepId,
      actionType: step.actionType,
      waveIndex: waveByStep.get(step.stepId) ?? -1,
      idempotencyKey: deriveIdempotencyKey(input.workflowId, input.runId, step.stepId),
      retryBudgetMs,
      status,
    });
  }

  let verdict: DurableWorkflowPlan['verdict'] = 'ready_to_execute';
  if (!validDag) verdict = 'invalid_dag';
  else if (failedId !== undefined) verdict = 'compensate_and_abort';
  else if (input.steps.length > 0 && completedSet.size >= input.steps.length) verdict = 'completed';

  return {
    workflowId: input.workflowId,
    runId: input.runId,
    validDag,
    validationErrors,
    executionWaves: waves,
    stepPlans,
    nextRunnableStepIds,
    compensationSequence: buildCompensationSequence(input.steps, waves, completedSet, failedId),
    totalRetryBudgetMs,
    verdict,
  };
}
