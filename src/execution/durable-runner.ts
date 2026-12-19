/**
 * Firestore / Cloud-Tasks Durable Step Runner.
 *
 * Orchestrates vetted workflow runs across process restarts and multi-day waits:
 * - Tracks (epoch, traceId) + per-step idempotency keys
 * - Resumes mid-workflow runs cleanly after crashes without re-running completed steps
 * - Schedules Cloud-Tasks wakeups for multi-day waiting runs
 * - Supports "Undo last action" via the durable SagaUndoStack
 * - Bridges services/errands and services/scheduling/workflow-engine (#2778)
 *
 * @module execution/durable-runner
 */

import { randomBytes } from 'node:crypto';
import { flagOn, type Env } from '../config/env-flag.js';
import type { UnifiedActionGate } from '../services/actions/action-gate.js';
import { createLogger } from '../utils/safe-logger.js';
import { SagaCoordinator } from './saga-coordinator.js';
import type {
  CloudTaskScheduler,
  DurableExecutionPersistence,
  DurableWorkflowRun,
  SagaExecutionResult,
  StepCompensationInput,
  StepHandlerSet,
} from './types.js';
import { SagaUndoStack, type UndoActionResult } from './undo-stack.js';
import { AIWorkflowStore, InMemoryExecutionStore } from './workflow-store.js';

const log = createLogger({ module: 'execution-durable-runner' });

export function isDurableWorkflowEngineEnabled(env?: Env): boolean {
  return flagOn('DURABLE_WORKFLOW_ENGINE', env);
}

export function isSagaCompensatingRollbackEnabled(env?: Env): boolean {
  return flagOn('SAGA_COMPENSATING_ROLLBACK', env);
}

export interface DurableWorkflowRunnerOptions {
  readonly workflowStore?: AIWorkflowStore;
  readonly persistence?: DurableExecutionPersistence;
  readonly taskScheduler?: CloudTaskScheduler;
  readonly actionGate?: UnifiedActionGate;
  readonly now?: () => Date;
  readonly requirePostConditionForMutations?: boolean;
}

export interface StartWorkflowRunParams {
  readonly userId: string;
  readonly definitionId: string;
  readonly definitionVersion?: number;
  readonly personaId?: string;
  readonly runId?: string;
  readonly traceId?: string;
  readonly initialContext?: Readonly<Record<string, unknown>>;
  readonly handlers: Readonly<Record<string, StepHandlerSet>>;
  readonly enableCompensation?: boolean;
}

export class DurableWorkflowRunner {
  readonly workflowStore: AIWorkflowStore;
  readonly persistence: DurableExecutionPersistence;
  private readonly coordinator: SagaCoordinator;
  private readonly undoStack: SagaUndoStack;
  private readonly taskScheduler?: CloudTaskScheduler;
  private readonly actionGate?: UnifiedActionGate;
  private readonly now: () => Date;
  private readonly requirePostConditionForMutations: boolean;

  constructor(options: DurableWorkflowRunnerOptions = {}) {
    this.workflowStore = options.workflowStore ?? new AIWorkflowStore();
    this.persistence = options.persistence ?? new InMemoryExecutionStore();
    this.now = options.now ?? (() => new Date());
    this.taskScheduler = options.taskScheduler;
    this.actionGate = options.actionGate;
    this.requirePostConditionForMutations = options.requirePostConditionForMutations ?? false;
    this.coordinator = new SagaCoordinator(this.persistence, this.now);
    this.undoStack = new SagaUndoStack(this.persistence, this.now);
  }

  async startRun(params: StartWorkflowRunParams): Promise<SagaExecutionResult> {
    const def = this.workflowStore.requireVettedDefinition(
      params.definitionId,
      params.definitionVersion
    );
    const runId = params.runId ?? `dwf_${randomBytes(6).toString('hex')}`;
    const traceId = params.traceId ?? `tr_${randomBytes(6).toString('hex')}`;
    const nowIso = this.now().toISOString();

    const run: DurableWorkflowRun = {
      runId,
      userId: params.userId,
      definitionId: def.definitionId,
      definitionVersion: def.version,
      personaId: params.personaId ?? 'ferni',
      epoch: 1,
      traceId,
      status: 'pending',
      currentStepIndex: 0,
      steps: def.steps.map((step) => ({
        stepId: step.id,
        status: 'pending',
        idempotencyKey: `${runId}:${step.id}:v${def.version}`,
        attempts: 0,
        ...(step.resourceKey ? { resourceKey: step.resourceKey } : {}),
      })),
      context: params.initialContext ?? {},
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    await this.persistence.saveRun(run);
    log.info(
      {
        runId,
        traceId,
        epoch: run.epoch,
        definitionId: def.definitionId,
        stepCount: def.steps.length,
      },
      'Started durable workflow run'
    );

    const enableCompensation = params.enableCompensation ?? isSagaCompensatingRollbackEnabled();
    const result = await this.coordinator.execute({
      definition: def,
      run,
      handlers: params.handlers,
      enableCompensation,
      requirePostConditionForMutations: this.requirePostConditionForMutations,
      actionGate: this.actionGate,
    });

    await this.maybeScheduleWakeup(result);
    return result;
  }

  /**
   * Cleanly resume a mid-workflow run after a process crash/restart or multi-day wait.
   * Bumps `epoch` so any stale worker holding an older epoch is fenced out, and skips
   * already-completed steps using persisted step idempotency records.
   */
  async resumeRun(params: {
    readonly userId: string;
    readonly runId: string;
    readonly handlers: Readonly<Record<string, StepHandlerSet>>;
    readonly contextPatch?: Readonly<Record<string, unknown>>;
    readonly enableCompensation?: boolean;
  }): Promise<SagaExecutionResult> {
    const existing = await this.persistence.getRun(params.userId, params.runId);
    if (!existing) {
      throw new Error(`Durable workflow run not found: ${params.runId}`);
    }
    const def = this.workflowStore.requireVettedDefinition(
      existing.definitionId,
      existing.definitionVersion
    );

    const nextEpoch = existing.epoch + 1;
    const resumed: DurableWorkflowRun = {
      ...existing,
      epoch: nextEpoch,
      status: 'running',
      wakeAt: undefined,
      context: params.contextPatch
        ? { ...existing.context, ...params.contextPatch }
        : existing.context,
      updatedAt: this.now().toISOString(),
    };

    const saved = await this.persistence.saveRun(resumed, existing.epoch);
    if (!saved) {
      return { ok: false, reasonCode: 'EPOCH_CONFLICT', run: existing, compensatedStepIds: [] };
    }

    log.info(
      {
        runId: resumed.runId,
        traceId: resumed.traceId,
        previousEpoch: existing.epoch,
        nextEpoch,
        currentStepIndex: resumed.currentStepIndex,
      },
      'Resuming durable workflow run with incremented epoch'
    );

    const enableCompensation = params.enableCompensation ?? isSagaCompensatingRollbackEnabled();
    const result = await this.coordinator.execute({
      definition: def,
      run: resumed,
      handlers: params.handlers,
      enableCompensation,
      requirePostConditionForMutations: this.requirePostConditionForMutations,
      actionGate: this.actionGate,
    });

    await this.maybeScheduleWakeup(result);
    return result;
  }

  /**
   * Process due waiting runs (invoked by Cloud Tasks / scheduler ticks).
   */
  async processDueRuns(
    resolveHandlers: (run: DurableWorkflowRun) => Readonly<Record<string, StepHandlerSet>>,
    limit = 20
  ): Promise<readonly SagaExecutionResult[]> {
    const due = await this.persistence.listDueRuns(this.now().toISOString(), limit);
    const results: SagaExecutionResult[] = [];
    for (const run of due) {
      const handlers = resolveHandlers(run);
      // Skip runs whose step handlers this process cannot supply rather than failing them with HANDLER_MISSING.
      if (Object.keys(handlers).length === 0) continue;
      const result = await this.resumeRun({
        userId: run.userId,
        runId: run.runId,
        handlers,
      });
      results.push(result);
    }
    return results;
  }

  async undoLastAction(
    userId: string,
    compensators: Readonly<
      Record<string, (input: StepCompensationInput) => Promise<Record<string, unknown> | void>>
    >
  ): Promise<UndoActionResult> {
    return this.undoStack.undoLastAction(userId, compensators);
  }

  private async maybeScheduleWakeup(result: SagaExecutionResult): Promise<void> {
    if (result.reasonCode !== 'WAITING' || !result.run.wakeAt || !this.taskScheduler) return;
    const scheduled = await this.taskScheduler.scheduleWakeup({
      userId: result.run.userId,
      runId: result.run.runId,
      traceId: result.run.traceId,
      epoch: result.run.epoch,
      wakeAt: result.run.wakeAt,
    });
    log.info(
      {
        runId: result.run.runId,
        traceId: result.run.traceId,
        taskId: scheduled.taskId,
        wakeAt: result.run.wakeAt,
      },
      'Scheduled Cloud Tasks wakeup for durable workflow'
    );
  }
}
