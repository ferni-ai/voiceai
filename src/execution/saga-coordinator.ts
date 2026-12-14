/**
 * Atomix / SagaLLM Step Execution Coordinator.
 *
 * Executes vetted workflow steps with per-resource locking frontiers, step
 * idempotency on crash/restart resume, optional UnifiedActionGate checks,
 * executable-contract post-condition verification, and reverse-order rollback.
 *
 * @module execution/saga-coordinator
 */

import { createLogger } from '../utils/safe-logger.js';
import { verifyPostCondition } from './contract-verifier.js';
import { failRunAndMaybeCompensate, replaceStepState } from './saga-rollback.js';
import type {
  DurableExecutionPersistence,
  DurableWorkflowRun,
  ExecuteSagaParams,
  SagaExecutionResult,
  StepExecutionInput,
  StepExecutionOutput,
  StepHandlerSet,
} from './types.js';
import { ResourceFrontierGuard, SagaUndoStack } from './undo-stack.js';

const log = createLogger({ module: 'execution-saga-coordinator' });

type StepOutcome =
  | { readonly kind: 'continue'; readonly run: DurableWorkflowRun }
  | { readonly kind: 'stop'; readonly result: SagaExecutionResult };

function resolveResourceKey(
  stepResourceKey: string | undefined,
  stepId: string,
  context: Readonly<Record<string, unknown>>
): string | undefined {
  if (stepResourceKey) return stepResourceKey;
  const perStep = context[`resourceKey_${stepId}`];
  return typeof perStep === 'string' && perStep.length > 0 ? perStep : undefined;
}

export class SagaCoordinator {
  private readonly frontierGuard: ResourceFrontierGuard;
  private readonly undoStack: SagaUndoStack;

  constructor(
    private readonly persistence: DurableExecutionPersistence,
    private readonly now: () => Date = () => new Date()
  ) {
    this.frontierGuard = new ResourceFrontierGuard(persistence, now);
    this.undoStack = new SagaUndoStack(persistence, now);
  }

  async execute(params: ExecuteSagaParams): Promise<SagaExecutionResult> {
    let run: DurableWorkflowRun = {
      ...params.run,
      status: 'running',
      wakeAt: undefined,
      updatedAt: this.now().toISOString(),
    };
    if (!(await this.persistence.saveRun(run, run.epoch))) {
      return { ok: false, reasonCode: 'EPOCH_CONFLICT', run, compensatedStepIds: [] };
    }

    for (let idx = run.currentStepIndex; idx < params.definition.steps.length; idx++) {
      const outcome = await this.executeSingleStep(params, run, idx);
      if (outcome.kind === 'stop') return outcome.result;
      run = outcome.run;
    }

    run = {
      ...run,
      status: 'completed',
      completedAt: this.now().toISOString(),
      updatedAt: this.now().toISOString(),
    };
    await this.persistence.saveRun(run, run.epoch);
    log.info(
      { runId: run.runId, traceId: run.traceId, epoch: run.epoch, stepCount: run.steps.length },
      'Durable workflow run completed'
    );
    return { ok: true, reasonCode: 'COMPLETED', run, compensatedStepIds: [] };
  }

  private async executeSingleStep(
    params: ExecuteSagaParams,
    initialRun: DurableWorkflowRun,
    idx: number
  ): Promise<StepOutcome> {
    const { definition, handlers, enableCompensation, actionGate } = params;
    const stepDef = definition.steps[idx];
    const existingState = initialRun.steps[idx];
    let run = initialRun;

    if (existingState?.status === 'completed') {
      log.debug(
        { runId: run.runId, stepId: stepDef.id, idempotencyKey: existingState.idempotencyKey },
        'Skipping already-completed step on resume'
      );
      return {
        kind: 'continue',
        run: { ...run, currentStepIndex: idx + 1, updatedAt: this.now().toISOString() },
      };
    }

    const handler = handlers[stepDef.id];
    if (!handler) return this.stopWithRollback(params, run, idx, 'HANDLER_MISSING');

    const resourceKey = resolveResourceKey(stepDef.resourceKey, stepDef.id, run.context);
    if (resourceKey) {
      const lease = await this.frontierGuard.acquire({
        userId: run.userId,
        resourceKey,
        ownerPersona: run.personaId,
        traceId: run.traceId,
        runId: run.runId,
        epoch: run.epoch,
      });
      if (!lease.acquired) {
        return this.stopWithRollback(params, run, idx, 'FRONTIER_COLLISION', 'FRONTIER_COLLISION');
      }
    }

    try {
      const stepInput: StepExecutionInput = {
        run,
        step: stepDef,
        idempotencyKey: existingState.idempotencyKey,
        context: run.context,
      };
      if (actionGate && handler.actionProposal) {
        const spec = handler.actionProposal(stepInput);
        if (spec && !actionGate.propose(spec.request).allowed && !spec.token) {
          return this.stopWithRollback(
            params,
            run,
            idx,
            'ACTION_GATE_DENIED',
            'ACTION_GATE_DENIED'
          );
        }
      }

      run = {
        ...run,
        currentStepIndex: idx,
        steps: replaceStepState(run.steps, idx, {
          status: 'running',
          attempts: existingState.attempts + 1,
          resourceKey,
          startedAt: this.now().toISOString(),
        }),
        updatedAt: this.now().toISOString(),
      };
      if (!(await this.persistence.saveRun(run, run.epoch))) {
        return {
          kind: 'stop',
          result: { ok: false, reasonCode: 'EPOCH_CONFLICT', run, compensatedStepIds: [] },
        };
      }

      const output = await handler.execute(stepInput);
      return await this.finalizeStepOutput(
        params,
        run,
        idx,
        stepInput,
        output,
        handler,
        resourceKey
      );
    } catch {
      return this.stopWithRollback({ ...params, enableCompensation }, run, idx, 'STEP_THREW');
    } finally {
      if (resourceKey) await this.frontierGuard.release(run.userId, resourceKey, run.traceId);
    }
  }

  private async finalizeStepOutput(
    params: ExecuteSagaParams,
    run: DurableWorkflowRun,
    idx: number,
    stepInput: StepExecutionInput,
    output: StepExecutionOutput,
    handler: StepHandlerSet,
    resourceKey: string | undefined
  ): Promise<StepOutcome> {
    const stepDef = params.definition.steps[idx];

    if (output.waitUntil) {
      const waitingRun: DurableWorkflowRun = {
        ...run,
        status: 'waiting',
        wakeAt: output.waitUntil,
        steps: replaceStepState(run.steps, idx, {
          status: 'waiting',
          wakeAt: output.waitUntil,
          ...(output.data ? { output: output.data } : {}),
        }),
        updatedAt: this.now().toISOString(),
      };
      await this.persistence.saveRun(waitingRun, waitingRun.epoch);
      log.info(
        {
          runId: waitingRun.runId,
          traceId: waitingRun.traceId,
          stepId: stepDef.id,
          wakeAt: output.waitUntil,
        },
        'Durable workflow paused for scheduled wakeup'
      );
      return {
        kind: 'stop',
        result: { ok: true, reasonCode: 'WAITING', run: waitingRun, compensatedStepIds: [] },
      };
    }

    if (!output.ok) {
      return this.stopWithRollback(params, run, idx, output.errorCode ?? 'STEP_FAILED');
    }

    let postConditionVerified: boolean | undefined;
    if (
      stepDef.mutating &&
      (handler.verifyPostCondition || params.requirePostConditionForMutations)
    ) {
      const check = await verifyPostCondition(stepInput, output, handler.verifyPostCondition);
      postConditionVerified = check.verified;
      if (!check.verified) {
        return this.stopWithRollback(
          params,
          { ...run, steps: replaceStepState(run.steps, idx, { postConditionVerified: false }) },
          idx,
          check.reasonCode,
          check.reasonCode === 'SILENT_NOOP_DETECTED' ? 'SILENT_NOOP_DETECTED' : undefined
        );
      }
    }

    const nextRun: DurableWorkflowRun = {
      ...run,
      currentStepIndex: idx + 1,
      context: output.data ? { ...run.context, [`step_${stepDef.id}`]: output.data } : run.context,
      steps: replaceStepState(run.steps, idx, {
        status: 'completed',
        completedAt: this.now().toISOString(),
        ...(output.data ? { output: output.data } : {}),
        ...(postConditionVerified !== undefined ? { postConditionVerified } : {}),
      }),
      updatedAt: this.now().toISOString(),
    };
    await this.persistence.saveRun(nextRun, nextRun.epoch);

    if (stepDef.mutating) {
      await this.undoStack.recordMutatingStep({
        userId: nextRun.userId,
        runId: nextRun.runId,
        traceId: nextRun.traceId,
        epoch: nextRun.epoch,
        stepId: stepDef.id,
        actionKind: stepDef.actionKind,
        resourceKey,
        output: output.data,
      });
    }
    return { kind: 'continue', run: nextRun };
  }

  private async stopWithRollback(
    params: ExecuteSagaParams,
    run: DurableWorkflowRun,
    failedIdx: number,
    errorCode: string,
    explicitReason?: SagaExecutionResult['reasonCode']
  ): Promise<StepOutcome> {
    const result = await failRunAndMaybeCompensate({
      persistence: this.persistence,
      now: this.now,
      definition: params.definition,
      run,
      failedIdx,
      errorCode,
      handlers: params.handlers,
      enableCompensation: params.enableCompensation,
      explicitReason,
    });
    return { kind: 'stop', result };
  }
}
