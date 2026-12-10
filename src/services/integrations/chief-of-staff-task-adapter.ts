/**
 * ActionGate- and Executable-Contract-verified Alex Chief-of-Staff task adapter.
 *
 * Covers task edit, reschedule, and delete operations behind ALEX_CHIEF_OF_STAFF:
 * - editTask / rescheduleTask: ActionGate + verifyPostCondition() + undo compensator.
 * - deleteTask: escalated to T2_EXTERNAL_COMM_OR_WRITE (explicit confirmed token
 *   bound to SHA-256 payload hash) + verifyPostCondition() + restore undo.
 *
 * @module services/integrations/chief-of-staff-task-adapter
 */

import type { Env } from '../../config/env-flag.js';
import { createLogger } from '../../utils/safe-logger.js';
import { getUnifiedActionGate, type UnifiedActionGate } from '../actions/action-gate.js';
import type { ActionProposalResult } from '../actions/action-gate-types.js';
import type { ConfirmationToken } from '../actions/action-hash.js';
import type { ActionSafetyState } from '../actions/action-policy.js';
import { executeGatedProviderWrite, type ProviderWriteResult } from './adapter-contract.js';

const log = createLogger({ module: 'integration-chief-of-staff-tasks' });

export type ManagedTaskPriority = 'low' | 'medium' | 'high' | 'urgent';

export interface ManagedTaskRecord {
  readonly id: string;
  readonly userId: string;
  readonly title: string;
  readonly priority: ManagedTaskPriority;
  readonly dueDateIso?: string;
}

export interface TaskPatch {
  readonly title?: string;
  readonly priority?: ManagedTaskPriority;
  readonly dueDateIso?: string;
}

export interface ChiefOfStaffTaskStorePort {
  readonly getTask: (userId: string, taskId: string) => Promise<ManagedTaskRecord | null>;
  readonly updateTask: (
    userId: string,
    taskId: string,
    patch: TaskPatch
  ) => Promise<ManagedTaskRecord | null>;
  readonly deleteTask: (userId: string, taskId: string) => Promise<boolean>;
  readonly restoreTask: (task: ManagedTaskRecord) => Promise<void>;
}

export interface EditTaskInput {
  readonly userId: string;
  readonly taskId: string;
  readonly newTitle?: string;
  readonly priority?: ManagedTaskPriority;
  readonly safety: ActionSafetyState;
  readonly actionId?: string;
  readonly requireConfirmation?: boolean;
}

export interface RescheduleTaskInput {
  readonly userId: string;
  readonly taskId: string;
  readonly dueDateIso: string;
  readonly safety: ActionSafetyState;
  readonly actionId?: string;
  readonly requireConfirmation?: boolean;
}

export interface DeleteTaskInput {
  readonly userId: string;
  readonly taskId: string;
  readonly safety: ActionSafetyState;
  readonly actionId?: string;
}

type TaskMutationResult = ProviderWriteResult<{
  readonly task: ManagedTaskRecord;
  readonly previous: ManagedTaskRecord;
}>;

export class ChiefOfStaffTaskAdapter {
  private readonly gate: UnifiedActionGate;
  private readonly store: ChiefOfStaffTaskStorePort;
  private readonly env?: Env;

  constructor(options: {
    readonly gate?: UnifiedActionGate;
    readonly store: ChiefOfStaffTaskStorePort;
    readonly env?: Env;
  }) {
    this.gate = options.gate ?? getUnifiedActionGate();
    this.store = options.store;
    this.env = options.env;
  }

  proposeEditTask(input: EditTaskInput): ActionProposalResult {
    return this.gate.propose({
      actionId: input.actionId,
      userId: input.userId,
      kind: 'update_task',
      channel: 'local',
      payload: {
        op: 'edit_task',
        taskId: input.taskId,
        ...(input.newTitle ? { newTitle: input.newTitle } : {}),
        ...(input.priority ? { priority: input.priority } : {}),
      },
      safety: input.safety,
      requireConfirmation: input.requireConfirmation,
    });
  }

  async editTask(input: EditTaskInput, token?: ConfirmationToken): Promise<TaskMutationResult> {
    return this.runTaskUpdate({
      operation: 'edit_task',
      actionId: input.actionId,
      userId: input.userId,
      taskId: input.taskId,
      safety: input.safety,
      requireConfirmation: input.requireConfirmation,
      payload: {
        op: 'edit_task',
        taskId: input.taskId,
        ...(input.newTitle ? { newTitle: input.newTitle } : {}),
        ...(input.priority ? { priority: input.priority } : {}),
      },
      patch: {
        ...(input.newTitle ? { title: input.newTitle } : {}),
        ...(input.priority ? { priority: input.priority } : {}),
      },
      verify: (obs) =>
        (!input.newTitle || obs.title === input.newTitle) &&
        (!input.priority || obs.priority === input.priority),
      token,
    });
  }

  proposeRescheduleTask(input: RescheduleTaskInput): ActionProposalResult {
    return this.gate.propose({
      actionId: input.actionId,
      userId: input.userId,
      kind: 'update_task',
      channel: 'local',
      payload: { op: 'reschedule_task', taskId: input.taskId, dueDateIso: input.dueDateIso },
      safety: input.safety,
      requireConfirmation: input.requireConfirmation,
    });
  }

  async rescheduleTask(
    input: RescheduleTaskInput,
    token?: ConfirmationToken
  ): Promise<TaskMutationResult> {
    return this.runTaskUpdate({
      operation: 'reschedule_task',
      actionId: input.actionId,
      userId: input.userId,
      taskId: input.taskId,
      safety: input.safety,
      requireConfirmation: input.requireConfirmation,
      payload: { op: 'reschedule_task', taskId: input.taskId, dueDateIso: input.dueDateIso },
      patch: { dueDateIso: input.dueDateIso },
      verify: (obs) => obs.dueDateIso === input.dueDateIso,
      token,
    });
  }

  proposeDeleteTask(input: DeleteTaskInput): ActionProposalResult {
    return this.gate.propose({
      actionId: input.actionId,
      userId: input.userId,
      kind: 'delete_task',
      channel: 'local',
      requestedTier: 'T2_EXTERNAL_COMM_OR_WRITE',
      payload: { op: 'delete_task', taskId: input.taskId },
      safety: input.safety,
      requireConfirmation: true,
    });
  }

  async deleteTask(
    input: DeleteTaskInput,
    token?: ConfirmationToken
  ): Promise<ProviderWriteResult<{ readonly deletedTask: ManagedTaskRecord }>> {
    const snapshot = await this.store.getTask(input.userId, input.taskId);
    const result = await executeGatedProviderWrite<{ readonly deletedTask: ManagedTaskRecord }>({
      adapter: 'alex-chief-of-staff-tasks',
      operation: 'delete_task',
      requiredFlags: ['ALEX_CHIEF_OF_STAFF'],
      env: this.env,
      gate: this.gate,
      proposal: {
        actionId: input.actionId,
        userId: input.userId,
        kind: 'delete_task',
        channel: 'local',
        requestedTier: 'T2_EXTERNAL_COMM_OR_WRITE',
        payload: { op: 'delete_task', taskId: input.taskId },
        safety: input.safety,
        requireConfirmation: true,
      },
      token,
      execute: async () => {
        if (!snapshot) return { ok: false, errorCode: 'TASK_NOT_FOUND' };
        const removed = await this.store.deleteTask(input.userId, input.taskId);
        return removed
          ? { ok: true, value: { deletedTask: snapshot } }
          : { ok: false, errorCode: 'TASK_DELETE_FAILED' };
      },
      verifyPostCondition: async () => {
        const observed = await this.store.getTask(input.userId, input.taskId);
        return {
          stateMatches: observed === null,
          observedStateHash: observed === null ? `task:deleted:${input.taskId}` : undefined,
        };
      },
      compensate: async (value) => {
        if (value?.deletedTask) await this.store.restoreTask(value.deletedTask);
      },
    });
    log.info(
      {
        operation: 'delete_task',
        taskId: input.taskId,
        ok: result.ok,
        reasonCode: result.reasonCode,
      },
      'Alex task delete completed'
    );
    return result;
  }

  private async runTaskUpdate(params: {
    readonly operation: 'edit_task' | 'reschedule_task';
    readonly actionId?: string;
    readonly userId: string;
    readonly taskId: string;
    readonly safety: ActionSafetyState;
    readonly requireConfirmation?: boolean;
    readonly payload: Readonly<Record<string, unknown>>;
    readonly patch: TaskPatch;
    readonly verify: (observed: ManagedTaskRecord) => boolean;
    readonly token?: ConfirmationToken;
  }): Promise<TaskMutationResult> {
    const previous = await this.store.getTask(params.userId, params.taskId);
    const result = await executeGatedProviderWrite<{
      readonly task: ManagedTaskRecord;
      readonly previous: ManagedTaskRecord;
    }>({
      adapter: 'alex-chief-of-staff-tasks',
      operation: params.operation,
      requiredFlags: ['ALEX_CHIEF_OF_STAFF'],
      env: this.env,
      gate: this.gate,
      proposal: {
        actionId: params.actionId,
        userId: params.userId,
        kind: 'update_task',
        channel: 'local',
        payload: params.payload,
        safety: params.safety,
        requireConfirmation: params.requireConfirmation,
      },
      token: params.token,
      execute: async () => {
        if (!previous) return { ok: false, errorCode: 'TASK_NOT_FOUND' };
        const updated = await this.store.updateTask(params.userId, params.taskId, params.patch);
        return updated
          ? { ok: true, value: { task: updated, previous } }
          : { ok: false, errorCode: 'TASK_UPDATE_FAILED' };
      },
      verifyPostCondition: async (value) => {
        if (!value) return { stateMatches: false };
        const observed = await this.store.getTask(params.userId, params.taskId);
        const ok = observed !== null && params.verify(observed);
        return {
          stateMatches: ok,
          observedStateHash: ok ? `task:${params.operation}:${params.taskId}` : undefined,
        };
      },
      compensate: async (value) => {
        if (value?.previous) await this.store.restoreTask(value.previous);
      },
    });
    log.info(
      {
        operation: params.operation,
        taskId: params.taskId,
        ok: result.ok,
        reasonCode: result.reasonCode,
      },
      'Alex task update completed'
    );
    return result;
  }
}
