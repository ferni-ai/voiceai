/**
 * Per-Resource Locking Frontiers & Durable Undo Stack ("Undo last action").
 *
 * - ResourceFrontierGuard prevents parallel persona collisions on the same
 *   resource (e.g., two personas booking the same calendar slot).
 * - SagaUndoStack records completed mutating actions durably and supports
 *   voice/UI "Undo last action" by invoking the step's compensating handler.
 *
 * @module execution/undo-stack
 */

import { randomBytes } from 'node:crypto';
import { createLogger } from '../utils/safe-logger.js';
import type {
  DurableExecutionPersistence,
  FrontierAcquireResult,
  SagaUndoRecord,
  StepCompensationInput,
} from './types.js';

const log = createLogger({ module: 'execution-undo-stack' });

const DEFAULT_FRONTIER_TTL_MS = 60_000;

export interface UndoActionResult {
  readonly ok: boolean;
  readonly reasonCode:
    'UNDONE' | 'NO_UNDOABLE_ACTION' | 'COMPENSATOR_MISSING' | 'COMPENSATION_FAILED';
  readonly undoId?: string;
  readonly stepId?: string;
  readonly runId?: string;
  readonly compensationOutput?: Record<string, unknown>;
}

/**
 * Per-resource locking frontier guard backed by DurableExecutionPersistence.
 */
export class ResourceFrontierGuard {
  constructor(
    private readonly persistence: DurableExecutionPersistence,
    private readonly now: () => Date = () => new Date(),
    private readonly defaultTtlMs: number = DEFAULT_FRONTIER_TTL_MS
  ) {}

  async acquire(params: {
    readonly userId: string;
    readonly resourceKey: string;
    readonly ownerPersona: string;
    readonly traceId: string;
    readonly runId: string;
    readonly epoch: number;
    readonly ttlMs?: number;
  }): Promise<FrontierAcquireResult> {
    const result = await this.persistence.acquireFrontier({
      ...params,
      nowIso: this.now().toISOString(),
      ttlMs: params.ttlMs ?? this.defaultTtlMs,
    });
    if (!result.acquired) {
      log.warn(
        {
          runId: params.runId,
          traceId: params.traceId,
          ownerPersona: params.ownerPersona,
          heldByPersona: result.heldByPersona,
          reasonCode: result.reasonCode,
        },
        'Per-resource frontier rejected concurrent persona access'
      );
    } else {
      log.debug(
        {
          runId: params.runId,
          traceId: params.traceId,
          ownerPersona: params.ownerPersona,
          reasonCode: result.reasonCode,
        },
        'Per-resource frontier acquired'
      );
    }
    return result;
  }

  async release(userId: string, resourceKey: string, traceId: string): Promise<boolean> {
    return this.persistence.releaseFrontier(userId, resourceKey, traceId);
  }
}

/**
 * Durable LIFO undo stack for mutating saga steps ("Undo last action").
 */
export class SagaUndoStack {
  constructor(
    private readonly persistence: DurableExecutionPersistence,
    private readonly now: () => Date = () => new Date()
  ) {}

  async recordMutatingStep(params: {
    readonly userId: string;
    readonly runId: string;
    readonly traceId: string;
    readonly epoch: number;
    readonly stepId: string;
    readonly actionKind: string;
    readonly resourceKey?: string;
    readonly output?: Record<string, unknown>;
  }): Promise<SagaUndoRecord> {
    const record: SagaUndoRecord = {
      undoId: `undo_${randomBytes(6).toString('hex')}`,
      userId: params.userId,
      runId: params.runId,
      traceId: params.traceId,
      epoch: params.epoch,
      stepId: params.stepId,
      actionKind: params.actionKind,
      ...(params.resourceKey ? { resourceKey: params.resourceKey } : {}),
      ...(params.output ? { output: params.output } : {}),
      status: 'available',
      executedAt: this.now().toISOString(),
    };
    await this.persistence.pushUndoRecord(record);
    log.info(
      {
        undoId: record.undoId,
        runId: record.runId,
        traceId: record.traceId,
        stepId: record.stepId,
        actionKind: record.actionKind,
      },
      'Recorded undoable mutating action'
    );
    return record;
  }

  async undoLastAction(
    userId: string,
    compensators: Readonly<
      Record<string, (input: StepCompensationInput) => Promise<Record<string, unknown> | void>>
    >
  ): Promise<UndoActionResult> {
    const records = await this.persistence.listUndoRecords(userId);
    const available = records.filter((r) => r.status === 'available');
    const latest = available.at(-1);
    if (!latest) {
      return { ok: false, reasonCode: 'NO_UNDOABLE_ACTION' };
    }
    const handler = compensators[latest.stepId] ?? compensators[latest.actionKind];
    if (!handler) {
      log.warn(
        { undoId: latest.undoId, stepId: latest.stepId, actionKind: latest.actionKind },
        'No compensator registered for undoable action'
      );
      return {
        ok: false,
        reasonCode: 'COMPENSATOR_MISSING',
        undoId: latest.undoId,
        stepId: latest.stepId,
        runId: latest.runId,
      };
    }
    try {
      const compensationOutput = await handler({
        userId: latest.userId,
        runId: latest.runId,
        traceId: latest.traceId,
        epoch: latest.epoch,
        stepId: latest.stepId,
        actionKind: latest.actionKind,
        resourceKey: latest.resourceKey,
        output: latest.output,
      });
      const compensatedAt = this.now().toISOString();
      await this.persistence.updateUndoStatus(userId, latest.undoId, 'compensated', compensatedAt);
      log.info(
        { undoId: latest.undoId, runId: latest.runId, stepId: latest.stepId },
        'Undo last action compensated successfully'
      );
      return {
        ok: true,
        reasonCode: 'UNDONE',
        undoId: latest.undoId,
        stepId: latest.stepId,
        runId: latest.runId,
        ...(compensationOutput ? { compensationOutput } : {}),
      };
    } catch (err) {
      if (err instanceof Error && err.message === 'NOTHING_TO_UNDO') {
        log.info(
          { undoId: latest.undoId, runId: latest.runId, stepId: latest.stepId },
          'Undo last action has no automatically reversible side effect'
        );
        return {
          ok: false,
          reasonCode: 'COMPENSATOR_MISSING',
          undoId: latest.undoId,
          stepId: latest.stepId,
          runId: latest.runId,
        };
      }
      await this.persistence.updateUndoStatus(userId, latest.undoId, 'failed');
      log.error(
        { undoId: latest.undoId, runId: latest.runId, stepId: latest.stepId },
        'Undo last action compensation failed'
      );
      return {
        ok: false,
        reasonCode: 'COMPENSATION_FAILED',
        undoId: latest.undoId,
        stepId: latest.stepId,
        runId: latest.runId,
      };
    }
  }
}
