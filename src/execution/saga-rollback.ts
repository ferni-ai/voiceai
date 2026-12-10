/**
 * Atomix / SagaLLM Reverse-Order Compensating Rollback Engine.
 *
 * Walks completed steps in strict reverse order (k-1 down to 0) on mid-saga
 * failure, frontier collision, gate denial, or post-condition mismatch,
 * invoking each step's `compensate()` handler and persisting every transition.
 *
 * @module execution/saga-rollback
 */

import { createLogger } from '../utils/safe-logger.js';
import type {
  DurableExecutionPersistence,
  DurableStepState,
  DurableWorkflowRun,
  SagaExecutionResult,
  StepHandlerSet,
  VettedWorkflowDefinition,
} from './types.js';

const log = createLogger({ module: 'execution-saga-rollback' });

export function replaceStepState(
  steps: readonly DurableStepState[],
  idx: number,
  patch: Partial<DurableStepState>
): readonly DurableStepState[] {
  return steps.map((s, i) => (i === idx ? { ...s, ...patch } : s));
}

export interface RollbackOutcome {
  readonly run: DurableWorkflowRun;
  readonly compensatedStepIds: readonly string[];
  readonly allSucceeded: boolean;
}

async function executeReverseCompensation(params: {
  readonly persistence: DurableExecutionPersistence;
  readonly now: () => Date;
  readonly definition: VettedWorkflowDefinition;
  readonly run: DurableWorkflowRun;
  readonly handlers: Readonly<Record<string, StepHandlerSet>>;
  readonly failureReason: string;
}): Promise<RollbackOutcome> {
  const { persistence, now, definition, handlers, failureReason } = params;
  let current: DurableWorkflowRun = {
    ...params.run,
    status: 'compensating',
    failureReason,
    updatedAt: now().toISOString(),
  };
  await persistence.saveRun(current, current.epoch);

  const compensatedStepIds: string[] = [];
  let allSucceeded = true;

  for (let i = current.steps.length - 1; i >= 0; i--) {
    const stepState = current.steps[i];
    if (stepState.status !== 'completed') continue;

    const stepDef = definition.steps[i];
    const handler = handlers[stepDef.id];
    if (!handler?.compensate) continue;

    try {
      const compOut = await handler.compensate({
        userId: current.userId,
        runId: current.runId,
        traceId: current.traceId,
        epoch: current.epoch,
        stepId: stepDef.id,
        actionKind: stepDef.actionKind,
        resourceKey: stepState.resourceKey,
        output: stepState.output,
      });
      compensatedStepIds.push(stepDef.id);
      current = {
        ...current,
        steps: replaceStepState(current.steps, i, {
          status: 'compensated',
          ...(compOut ? { compensationOutput: compOut } : {}),
        }),
        updatedAt: now().toISOString(),
      };
      await persistence.saveRun(current, current.epoch);
    } catch {
      allSucceeded = false;
      current = {
        ...current,
        steps: replaceStepState(current.steps, i, {
          status: 'compensation_failed',
          errorCode: 'COMPENSATION_ERROR',
        }),
        updatedAt: now().toISOString(),
      };
      await persistence.saveRun(current, current.epoch);
    }
  }

  current = {
    ...current,
    status: allSucceeded ? 'compensated' : 'failed',
    updatedAt: now().toISOString(),
  };
  await persistence.saveRun(current, current.epoch);

  log.info(
    {
      runId: current.runId,
      traceId: current.traceId,
      epoch: current.epoch,
      compensatedCount: compensatedStepIds.length,
      allSucceeded,
      failureReason,
    },
    'Saga reverse-order compensation finished'
  );

  return { run: current, compensatedStepIds, allSucceeded };
}

export async function failRunAndMaybeCompensate(params: {
  readonly persistence: DurableExecutionPersistence;
  readonly now: () => Date;
  readonly definition: VettedWorkflowDefinition;
  readonly run: DurableWorkflowRun;
  readonly failedIdx: number;
  readonly errorCode: string;
  readonly handlers: Readonly<Record<string, StepHandlerSet>>;
  readonly enableCompensation: boolean;
  readonly explicitReason?: SagaExecutionResult['reasonCode'];
}): Promise<SagaExecutionResult> {
  const {
    persistence,
    now,
    definition,
    failedIdx,
    errorCode,
    handlers,
    enableCompensation,
    explicitReason,
  } = params;
  const failedStepId = definition.steps[failedIdx]?.id;
  const markedFailed: DurableWorkflowRun = {
    ...params.run,
    status: 'failed',
    failureReason: errorCode,
    steps: replaceStepState(params.run.steps, failedIdx, { status: 'failed', errorCode }),
    updatedAt: now().toISOString(),
  };
  await persistence.saveRun(markedFailed, markedFailed.epoch);

  if (!enableCompensation) {
    return {
      ok: false,
      reasonCode: explicitReason ?? 'FAILED_NO_COMPENSATION',
      run: markedFailed,
      compensatedStepIds: [],
      failedStepId,
    };
  }

  const rolled = await executeReverseCompensation({
    persistence,
    now,
    definition,
    run: markedFailed,
    handlers,
    failureReason: errorCode,
  });
  return {
    ok: false,
    reasonCode: explicitReason ?? (rolled.allSucceeded ? 'COMPENSATED' : 'COMPENSATION_PARTIAL'),
    run: rolled.run,
    compensatedStepIds: rolled.compensatedStepIds,
    failedStepId,
  };
}
