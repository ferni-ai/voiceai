/**
 * Durable Errand Workflow State-Machine Verifier
 *
 * Pure deterministic static analyzer that validates multi-step errand workflow
 * specifications for durable execution readiness (Cloud Workflows / Temporal)
 * instead of legacy cron-polled Firestore flags.
 *
 * Checks:
 * - Durable execution engine (flags cron_firestore / in_memory polling)
 * - DAG acyclicity & dependency integrity (Kahn's topological sort)
 * - Idempotency key coverage on mutating steps
 * - Bounded step timeouts, exponential retry budgets, and compensation/DLQ
 *
 * @module diagnostics/durable-errand-workflow-verifier
 */

type ErrandStepKind = 'read' | 'mutating' | 'notify' | 'wait';
type BackoffStrategy = 'exponential' | 'linear' | 'fixed' | 'none';
export type WorkflowEngine = 'cloud_workflows' | 'temporal' | 'cron_firestore' | 'in_memory';

export interface ErrandStepInput {
  id: string;
  kind: ErrandStepKind;
  dependsOn?: string[];
  idempotencyKey?: string;
  maxRetries?: number;
  backoffStrategy?: BackoffStrategy;
  timeoutSeconds?: number;
  compensationStepId?: string;
  deadLetterTarget?: string;
}

export interface ErrandWorkflowSpec {
  workflowId: string;
  executionEngine: WorkflowEngine;
  steps: ErrandStepInput[];
  globalTimeoutSeconds?: number;
}

interface DurableWorkflowFinding {
  code: string;
  severity: 'error' | 'warning';
  stepId?: string;
  message: string;
}

export interface DurableWorkflowAuditReport {
  workflowId: string;
  executionEngine: WorkflowEngine;
  status: 'durable_ready' | 'warnings_only' | 'non_durable';
  isAcyclic: boolean;
  topologicalOrder: string[];
  stepCount: number;
  mutatingStepCount: number;
  idempotencyCoverage: number;
  errorCount: number;
  warningCount: number;
  findings: DurableWorkflowFinding[];
}

const MAX_STEP_TIMEOUT_SECONDS = 3600;
const MAX_STEP_RETRIES = 10;

function buildDependencyGraph(
  steps: ErrandStepInput[],
  stepIds: Set<string>
): { inDegree: Map<string, number>; adjacency: Map<string, string[]> } {
  const inDegree = new Map<string, number>();
  const adjacency = new Map<string, string[]>();

  for (const id of stepIds) {
    inDegree.set(id, 0);
    adjacency.set(id, []);
  }

  for (const step of steps) {
    for (const dep of step.dependsOn ?? []) {
      if (!stepIds.has(dep)) continue;
      adjacency.get(dep)?.push(step.id);
      inDegree.set(step.id, (inDegree.get(step.id) ?? 0) + 1);
    }
  }

  return { inDegree, adjacency };
}

function computeTopologicalOrder(
  steps: ErrandStepInput[],
  stepIds: Set<string>
): { isAcyclic: boolean; order: string[] } {
  const { inDegree, adjacency } = buildDependencyGraph(steps, stepIds);

  const queue: string[] = [];
  for (const [id, deg] of inDegree.entries()) {
    if (deg === 0) queue.push(id);
  }
  queue.sort();

  const order: string[] = [];
  while (queue.length > 0) {
    const current = queue.shift();
    if (!current) break;
    order.push(current);
    const neighbors = [...(adjacency.get(current) ?? [])].sort();
    for (const next of neighbors) {
      const updated = (inDegree.get(next) ?? 1) - 1;
      inDegree.set(next, updated);
      if (updated === 0) queue.push(next);
    }
  }

  return { isAcyclic: order.length === stepIds.size, order };
}

function auditMutatingStep(
  step: ErrandStepInput,
  stepIds: Set<string>,
  findings: DurableWorkflowFinding[]
): boolean {
  const hasIdempotencyKey = Boolean(step.idempotencyKey && step.idempotencyKey.trim().length > 0);
  if (!hasIdempotencyKey) {
    findings.push({
      code: 'MISSING_IDEMPOTENCY_KEY',
      severity: 'error',
      stepId: step.id,
      message: `Mutating step "${step.id}" must declare an idempotencyKey for safe retries.`,
    });
  }

  if (step.compensationStepId && !stepIds.has(step.compensationStepId)) {
    findings.push({
      code: 'INVALID_COMPENSATION_STEP',
      severity: 'error',
      stepId: step.id,
      message: `Step "${step.id}" references unknown compensation step "${step.compensationStepId}".`,
    });
  } else if (!step.compensationStepId && !step.deadLetterTarget) {
    findings.push({
      code: 'MISSING_COMPENSATION_OR_DLQ',
      severity: 'warning',
      stepId: step.id,
      message: `Mutating step "${step.id}" should specify compensationStepId or deadLetterTarget.`,
    });
  }

  return hasIdempotencyKey;
}

function auditStepResilience(step: ErrandStepInput, findings: DurableWorkflowFinding[]): void {
  const timeout = step.timeoutSeconds;
  if (timeout === undefined || timeout <= 0 || timeout > MAX_STEP_TIMEOUT_SECONDS) {
    findings.push({
      code: 'UNBOUNDED_STEP_TIMEOUT',
      severity: 'error',
      stepId: step.id,
      message: `Step "${step.id}" timeoutSeconds must be between 1 and ${MAX_STEP_TIMEOUT_SECONDS}.`,
    });
  }

  const retries = step.maxRetries;
  if (retries === undefined || retries < 0 || retries > MAX_STEP_RETRIES) {
    findings.push({
      code: 'UNBOUNDED_RETRY_BUDGET',
      severity: 'warning',
      stepId: step.id,
      message: `Step "${step.id}" maxRetries should be bounded within 0..${MAX_STEP_RETRIES}.`,
    });
  } else if (retries > 0 && step.backoffStrategy !== 'exponential') {
    findings.push({
      code: 'NON_EXPONENTIAL_BACKOFF',
      severity: 'warning',
      stepId: step.id,
      message: `Step "${step.id}" retries (${retries}) should use exponential backoff.`,
    });
  }
}

function collectStepIdsAndDeps(
  steps: ErrandStepInput[],
  findings: DurableWorkflowFinding[]
): Set<string> {
  const stepIds = new Set<string>();
  for (const step of steps) {
    if (!step.id || step.id.trim().length === 0) {
      findings.push({
        code: 'INVALID_STEP_ID',
        severity: 'error',
        message: 'Every workflow step must have a non-empty id.',
      });
      continue;
    }
    if (stepIds.has(step.id)) {
      findings.push({
        code: 'DUPLICATE_STEP_ID',
        severity: 'error',
        stepId: step.id,
        message: `Duplicate workflow step id "${step.id}".`,
      });
    }
    stepIds.add(step.id);
  }

  for (const step of steps) {
    for (const dep of step.dependsOn ?? []) {
      if (!stepIds.has(dep)) {
        findings.push({
          code: 'MISSING_DEPENDENCY',
          severity: 'error',
          stepId: step.id,
          message: `Step "${step.id}" depends on unknown step "${dep}".`,
        });
      }
    }
  }
  return stepIds;
}

export function verifyDurableErrandWorkflow(spec: ErrandWorkflowSpec): DurableWorkflowAuditReport {
  const findings: DurableWorkflowFinding[] = [];

  if (spec.executionEngine === 'cron_firestore' || spec.executionEngine === 'in_memory') {
    findings.push({
      code: 'NON_DURABLE_ENGINE',
      severity: 'error',
      message: `Engine "${spec.executionEngine}" is non-durable; migrate to cloud_workflows or temporal.`,
    });
  }

  if (spec.steps.length === 0) {
    findings.push({
      code: 'EMPTY_WORKFLOW',
      severity: 'error',
      message: 'Workflow must contain at least one step.',
    });
  }

  if (spec.globalTimeoutSeconds === undefined || spec.globalTimeoutSeconds <= 0) {
    findings.push({
      code: 'MISSING_GLOBAL_TIMEOUT',
      severity: 'warning',
      message: 'Workflow should declare a positive globalTimeoutSeconds ceiling.',
    });
  }

  const stepIds = collectStepIdsAndDeps(spec.steps, findings);
  const { isAcyclic, order } = computeTopologicalOrder(spec.steps, stepIds);
  if (!isAcyclic) {
    findings.push({
      code: 'WORKFLOW_CYCLE_DETECTED',
      severity: 'error',
      message: 'Workflow dependency graph contains a cycle and cannot execute as a DAG.',
    });
  }

  let mutatingStepCount = 0;
  let idempotentMutatingCount = 0;
  for (const step of spec.steps) {
    auditStepResilience(step, findings);
    if (step.kind === 'mutating') {
      mutatingStepCount += 1;
      if (auditMutatingStep(step, stepIds, findings)) {
        idempotentMutatingCount += 1;
      }
    }
  }

  const idempotencyCoverage =
    mutatingStepCount === 0
      ? 1
      : Math.round((idempotentMutatingCount / mutatingStepCount) * 1000) / 1000;
  const errorCount = findings.filter((f) => f.severity === 'error').length;
  const warningCount = findings.filter((f) => f.severity === 'warning').length;
  const status: DurableWorkflowAuditReport['status'] =
    errorCount > 0 ? 'non_durable' : warningCount > 0 ? 'warnings_only' : 'durable_ready';

  return {
    workflowId: spec.workflowId,
    executionEngine: spec.executionEngine,
    status,
    isAcyclic,
    topologicalOrder: order,
    stepCount: spec.steps.length,
    mutatingStepCount,
    idempotencyCoverage,
    errorCount,
    warningCount,
    findings,
  };
}
