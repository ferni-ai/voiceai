/**
 * Durable Multi-Step Errand Workflow State Machine & Recovery Planner
 *
 * Pure idempotent DAG planner for multi-step errands and follow-through:
 * - Dependency-ordered step readiness resolution
 * - Lease-token fencing & expired-lease reclamation
 * - Bounded exponential retry backoff
 * - Reverse-order compensating rollback planning on terminal failure
 * - Dead-letter escalation when non-compensable or exhausted
 */

export type WorkflowStepStatus =
  'pending' | 'running' | 'completed' | 'failed' | 'compensated' | 'dead_lettered';

type WorkflowStatus = 'running' | 'completed' | 'compensating' | 'rolled_back' | 'dead_lettered';

export interface WorkflowStepSpec {
  readonly id: string;
  readonly action: string;
  readonly dependsOn: readonly string[];
  readonly maxAttempts: number;
  readonly baseBackoffMs: number;
  readonly compensationAction?: string;
  readonly idempotencyKey: string;
}

export interface WorkflowStepState {
  readonly id: string;
  readonly status: WorkflowStepStatus;
  readonly attempts: number;
  readonly leaseOwner?: string;
  readonly leaseExpiresAtMs?: number;
  readonly nextRetryAtMs?: number;
  readonly lastError?: string;
  readonly completedAtMs?: number;
}

export interface WorkflowExecutionInput {
  readonly workflowId: string;
  readonly nowMs: number;
  readonly workerId: string;
  readonly leaseTtlMs?: number;
  readonly specs: readonly WorkflowStepSpec[];
  readonly states: readonly WorkflowStepState[];
}

interface WorkflowDispatchAction {
  readonly kind: 'execute' | 'compensate' | 'dead_letter';
  readonly stepId: string;
  readonly action: string;
  readonly idempotencyKey: string;
  readonly leaseToken: string;
  readonly leaseExpiresAtMs: number;
  readonly attempt: number;
}

interface WorkflowStatusSummary {
  readonly completed: number;
  readonly running: number;
  readonly pending: number;
  readonly failed: number;
  readonly compensated: number;
  readonly deadLettered: number;
}

export interface WorkflowPlanResult {
  readonly workflowId: string;
  readonly status: WorkflowStatus;
  readonly runnable: readonly WorkflowDispatchAction[];
  readonly compensations: readonly WorkflowDispatchAction[];
  readonly deadLetters: readonly WorkflowDispatchAction[];
  readonly expiredLeasesReclaimed: readonly string[];
  readonly nextWakeupAtMs: number | null;
  readonly summary: WorkflowStatusSummary;
}

interface StepOutcomeInput {
  readonly ok: boolean;
  readonly nowMs: number;
  readonly error?: string;
  readonly leaseOwner?: string;
}

interface DispatchContext {
  readonly workflowId: string;
  readonly workerId: string;
  readonly leaseExpiresAtMs: number;
}

const DEFAULT_LEASE_TTL_MS = 30_000;
const MAX_BACKOFF_MS = 3_600_000;

function computeRetryBackoffMs(
  baseBackoffMs: number,
  attempt: number,
  maxBackoffMs = MAX_BACKOFF_MS
): number {
  const safeBase = Math.max(100, Math.floor(baseBackoffMs));
  const exponent = Math.max(0, Math.min(16, Math.floor(attempt) - 1));
  return Math.min(maxBackoffMs, safeBase * Math.pow(2, exponent));
}

export function applyStepOutcome(
  state: WorkflowStepState,
  spec: WorkflowStepSpec,
  outcome: StepOutcomeInput
): WorkflowStepState {
  if (
    state.leaseOwner !== undefined &&
    outcome.leaseOwner !== undefined &&
    state.leaseOwner !== outcome.leaseOwner
  ) {
    return state;
  }

  if (outcome.ok) {
    return {
      id: state.id,
      status: 'completed',
      attempts: state.attempts,
      completedAtMs: outcome.nowMs,
    };
  }

  const exhausted = state.attempts >= Math.max(1, spec.maxAttempts);
  return {
    id: state.id,
    status: exhausted ? 'dead_lettered' : 'failed',
    attempts: state.attempts,
    lastError: outcome.error ?? 'step_failed',
    nextRetryAtMs: exhausted
      ? undefined
      : outcome.nowMs + computeRetryBackoffMs(spec.baseBackoffMs, state.attempts),
  };
}

function buildStateMap(
  specs: readonly WorkflowStepSpec[],
  states: readonly WorkflowStepState[]
): Map<string, WorkflowStepState> {
  const map = new Map<string, WorkflowStepState>();
  for (const state of states) map.set(state.id, state);
  for (const spec of specs) {
    if (!map.has(spec.id)) map.set(spec.id, { id: spec.id, status: 'pending', attempts: 0 });
  }
  return map;
}

function buildAction(
  kind: WorkflowDispatchAction['kind'],
  spec: WorkflowStepSpec,
  ctx: DispatchContext,
  attempt: number
): WorkflowDispatchAction {
  const action =
    kind === 'compensate' ? (spec.compensationAction ?? `compensate:${spec.action}`) : spec.action;
  return {
    kind,
    stepId: spec.id,
    action,
    idempotencyKey: `${spec.idempotencyKey}:${kind}:${String(attempt)}`,
    leaseToken: `${ctx.workflowId}:${spec.id}:${ctx.workerId}:${String(attempt)}`,
    leaseExpiresAtMs: ctx.leaseExpiresAtMs,
    attempt,
  };
}

function summarizeStates(states: Iterable<WorkflowStepState>): WorkflowStatusSummary {
  const counts = {
    completed: 0,
    running: 0,
    pending: 0,
    failed: 0,
    compensated: 0,
    deadLettered: 0,
  };
  for (const s of states) {
    if (s.status === 'dead_lettered') counts.deadLettered += 1;
    else counts[s.status] += 1;
  }
  return counts;
}

function minWakeup(current: number | null, candidate: number | undefined): number | null {
  if (candidate === undefined || !Number.isFinite(candidate)) return current;
  return current === null || candidate < current ? candidate : current;
}

function reclaimExpiredLeases(
  specs: readonly WorkflowStepSpec[],
  stateMap: Map<string, WorkflowStepState>,
  nowMs: number
): { reclaimed: string[]; nextWakeupAtMs: number | null } {
  const reclaimed: string[] = [];
  let nextWakeupAtMs: number | null = null;

  for (const spec of specs) {
    const st = stateMap.get(spec.id);
    if (st?.status !== 'running') continue;
    if (st.leaseExpiresAtMs !== undefined && st.leaseExpiresAtMs <= nowMs) {
      reclaimed.push(spec.id);
      const exhausted = st.attempts >= Math.max(1, spec.maxAttempts);
      stateMap.set(spec.id, {
        ...st,
        status: exhausted ? 'dead_lettered' : 'failed',
        lastError: 'lease_expired',
        nextRetryAtMs: exhausted ? undefined : nowMs,
      });
    } else {
      nextWakeupAtMs = minWakeup(nextWakeupAtMs, st.leaseExpiresAtMs);
    }
  }
  return { reclaimed, nextWakeupAtMs };
}

function planCompensations(
  specs: readonly WorkflowStepSpec[],
  stateMap: Map<string, WorkflowStepState>,
  ctx: DispatchContext
): WorkflowDispatchAction[] {
  const actions: WorkflowDispatchAction[] = [];
  for (let i = specs.length - 1; i >= 0; i -= 1) {
    const spec = specs.at(i);
    if (spec?.compensationAction === undefined) continue;
    if (stateMap.get(spec.id)?.status === 'completed') {
      actions.push(buildAction('compensate', spec, ctx, 1));
    }
  }
  return actions;
}

function resolveWorkflowStatus(
  summary: WorkflowStatusSummary,
  total: number,
  compensationsCount: number
): WorkflowStatus {
  if (total === 0 || summary.completed === total) return 'completed';
  if (summary.deadLettered > 0) {
    if (compensationsCount > 0) return 'compensating';
    if (summary.compensated > 0 && summary.completed === 0) return 'rolled_back';
    return 'dead_lettered';
  }
  return 'running';
}

export function planDurableWorkflowStep(input: WorkflowExecutionInput): WorkflowPlanResult {
  const leaseTtlMs = Math.max(1_000, input.leaseTtlMs ?? DEFAULT_LEASE_TTL_MS);
  const ctx: DispatchContext = {
    workflowId: input.workflowId,
    workerId: input.workerId,
    leaseExpiresAtMs: input.nowMs + leaseTtlMs,
  };
  const stateMap = buildStateMap(input.specs, input.states);
  const { reclaimed, nextWakeupAtMs: leaseWakeup } = reclaimExpiredLeases(
    input.specs,
    stateMap,
    input.nowMs
  );
  let nextWakeupAtMs = leaseWakeup;

  const summary = summarizeStates(stateMap.values());
  const hasTerminalFailure = summary.deadLettered > 0;
  const compensations = hasTerminalFailure ? planCompensations(input.specs, stateMap, ctx) : [];
  const runnable: WorkflowDispatchAction[] = [];
  const deadLetters: WorkflowDispatchAction[] = [];

  for (const spec of input.specs) {
    const st = stateMap.get(spec.id);
    if (st === undefined) continue;
    if (st.status === 'dead_lettered') {
      deadLetters.push(buildAction('dead_letter', spec, ctx, st.attempts));
      continue;
    }
    if (hasTerminalFailure || (st.status !== 'pending' && st.status !== 'failed')) continue;
    if (st.nextRetryAtMs !== undefined && st.nextRetryAtMs > input.nowMs) {
      nextWakeupAtMs = minWakeup(nextWakeupAtMs, st.nextRetryAtMs);
      continue;
    }
    if (spec.dependsOn.every((dep) => stateMap.get(dep)?.status === 'completed')) {
      runnable.push(buildAction('execute', spec, ctx, st.attempts + 1));
    }
  }

  return {
    workflowId: input.workflowId,
    status: resolveWorkflowStatus(summary, input.specs.length, compensations.length),
    runnable,
    compensations,
    deadLetters,
    expiredLeasesReclaimed: reclaimed,
    nextWakeupAtMs,
    summary,
  };
}
