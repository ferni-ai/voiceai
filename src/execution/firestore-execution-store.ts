/**
 * Firestore-backed DurableExecutionPersistence adapter.
 *
 * Persists workflow runs, per-resource locking frontiers, and saga undo records
 * in user-keyed top-level collections registered in user-stores.ts for GDPR erasure
 * and user-records-export.ts for data portability.
 *
 * Collections:
 * - durable_workflow_runs (field: userId)
 * - resource_frontiers    (field: userId)
 * - saga_undo_records     (field: userId)
 *
 * @module execution/firestore-execution-store
 */

import type { Firestore } from '@google-cloud/firestore';
import { cleanForFirestore, safeSet, safeUpdate } from '../utils/safe-firestore.js';
import { createLogger } from '../utils/safe-logger.js';
import type {
  DurableExecutionPersistence,
  DurableWorkflowRun,
  FrontierAcquireResult,
  ResourceFrontierLease,
  SagaUndoRecord,
} from './types.js';

const log = createLogger({ module: 'execution-firestore-store' });

const DURABLE_WORKFLOW_RUNS_COLLECTION = 'durable_workflow_runs';
const RESOURCE_FRONTIERS_COLLECTION = 'resource_frontiers';
const SAGA_UNDO_RECORDS_COLLECTION = 'saga_undo_records';

function encodeFrontierDocId(userId: string, resourceKey: string): string {
  const encoded = Buffer.from(`${userId}:${resourceKey}`, 'utf8').toString('base64url');
  return `fr_${encoded.slice(0, 120)}`;
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null;
}

function parseWorkflowRun(raw: unknown): DurableWorkflowRun | null {
  if (!isRecord(raw)) return null;
  if (
    typeof raw.runId !== 'string' ||
    typeof raw.userId !== 'string' ||
    typeof raw.definitionId !== 'string' ||
    typeof raw.epoch !== 'number' ||
    typeof raw.traceId !== 'string' ||
    typeof raw.status !== 'string' ||
    !Array.isArray(raw.steps)
  ) {
    return null;
  }
  return {
    runId: raw.runId,
    userId: raw.userId,
    definitionId: raw.definitionId,
    definitionVersion: typeof raw.definitionVersion === 'number' ? raw.definitionVersion : 1,
    personaId: typeof raw.personaId === 'string' ? raw.personaId : 'ferni',
    epoch: raw.epoch,
    traceId: raw.traceId,
    status: raw.status as DurableWorkflowRun['status'],
    currentStepIndex: typeof raw.currentStepIndex === 'number' ? raw.currentStepIndex : 0,
    steps: raw.steps as DurableWorkflowRun['steps'],
    context: isRecord(raw.context) ? raw.context : {},
    ...(typeof raw.wakeAt === 'string' ? { wakeAt: raw.wakeAt } : {}),
    createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : new Date(0).toISOString(),
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : new Date(0).toISOString(),
    ...(typeof raw.completedAt === 'string' ? { completedAt: raw.completedAt } : {}),
    ...(typeof raw.failureReason === 'string' ? { failureReason: raw.failureReason } : {}),
  };
}

function parseFrontier(raw: unknown): ResourceFrontierLease | null {
  if (!isRecord(raw)) return null;
  if (
    typeof raw.frontierId !== 'string' ||
    typeof raw.userId !== 'string' ||
    typeof raw.resourceKey !== 'string' ||
    typeof raw.ownerPersona !== 'string' ||
    typeof raw.traceId !== 'string' ||
    typeof raw.expiresAt !== 'string'
  ) {
    return null;
  }
  return {
    frontierId: raw.frontierId,
    userId: raw.userId,
    resourceKey: raw.resourceKey,
    ownerPersona: raw.ownerPersona,
    traceId: raw.traceId,
    runId: typeof raw.runId === 'string' ? raw.runId : '',
    epoch: typeof raw.epoch === 'number' ? raw.epoch : 1,
    acquiredAt: typeof raw.acquiredAt === 'string' ? raw.acquiredAt : raw.expiresAt,
    expiresAt: raw.expiresAt,
  };
}

function parseUndoRecord(raw: unknown): SagaUndoRecord | null {
  if (!isRecord(raw)) return null;
  if (
    typeof raw.undoId !== 'string' ||
    typeof raw.userId !== 'string' ||
    typeof raw.runId !== 'string' ||
    typeof raw.stepId !== 'string' ||
    typeof raw.status !== 'string'
  ) {
    return null;
  }
  return {
    undoId: raw.undoId,
    userId: raw.userId,
    runId: raw.runId,
    traceId: typeof raw.traceId === 'string' ? raw.traceId : '',
    epoch: typeof raw.epoch === 'number' ? raw.epoch : 1,
    stepId: raw.stepId,
    actionKind: typeof raw.actionKind === 'string' ? raw.actionKind : 'unknown',
    ...(typeof raw.resourceKey === 'string' ? { resourceKey: raw.resourceKey } : {}),
    ...(isRecord(raw.output) ? { output: raw.output } : {}),
    status: raw.status as SagaUndoRecord['status'],
    executedAt: typeof raw.executedAt === 'string' ? raw.executedAt : new Date(0).toISOString(),
    ...(typeof raw.compensatedAt === 'string' ? { compensatedAt: raw.compensatedAt } : {}),
  };
}

export class FirestoreExecutionStore implements DurableExecutionPersistence {
  constructor(private readonly db: Firestore) {}

  async saveRun(run: DurableWorkflowRun, expectedEpoch?: number): Promise<boolean> {
    // Only waiting runs keep wakeAt so the single-field wakeAt index contains strictly waiting runs.
    const storedRun: DurableWorkflowRun =
      run.status === 'waiting' ? run : { ...run, wakeAt: undefined };
    const ref = this.db.collection(DURABLE_WORKFLOW_RUNS_COLLECTION).doc(run.runId);
    if (expectedEpoch === undefined) {
      await safeSet(ref, storedRun);
      log.debug({ runId: run.runId, epoch: run.epoch, status: run.status }, 'Saved durable run');
      return true;
    }
    return this.db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      const existing = snap.exists ? parseWorkflowRun(snap.data()) : null;
      if (existing && existing.epoch !== expectedEpoch) {
        log.warn(
          { runId: run.runId, expectedEpoch, actualEpoch: existing.epoch },
          'Epoch mismatch prevented stale run overwrite'
        );
        return false;
      }
      tx.set(ref, cleanForFirestore(storedRun));
      return true;
    });
  }

  async getRun(userId: string, runId: string): Promise<DurableWorkflowRun | null> {
    const snap = await this.db.collection(DURABLE_WORKFLOW_RUNS_COLLECTION).doc(runId).get();
    if (!snap.exists) return null;
    const parsed = parseWorkflowRun(snap.data());
    if (!parsed || parsed.userId !== userId) return null;
    return parsed;
  }

  async listUserRuns(userId: string): Promise<DurableWorkflowRun[]> {
    const snap = await this.db
      .collection(DURABLE_WORKFLOW_RUNS_COLLECTION)
      .where('userId', '==', userId)
      .get();
    return snap.docs
      .map((d) => parseWorkflowRun(d.data()))
      .filter((r): r is DurableWorkflowRun => r !== null);
  }

  async listDueRuns(nowIso: string, limit: number): Promise<DurableWorkflowRun[]> {
    const snap = await this.db
      .collection(DURABLE_WORKFLOW_RUNS_COLLECTION)
      .where('wakeAt', '<=', nowIso)
      .orderBy('wakeAt', 'asc')
      .limit(limit)
      .get();
    return snap.docs
      .map((d) => parseWorkflowRun(d.data()))
      .filter(
        (r): r is DurableWorkflowRun =>
          r !== null && r.status === 'waiting' && r.wakeAt !== undefined && r.wakeAt <= nowIso
      );
  }

  async acquireFrontier(params: {
    readonly userId: string;
    readonly resourceKey: string;
    readonly ownerPersona: string;
    readonly traceId: string;
    readonly runId: string;
    readonly epoch: number;
    readonly nowIso: string;
    readonly ttlMs: number;
  }): Promise<FrontierAcquireResult> {
    const docId = encodeFrontierDocId(params.userId, params.resourceKey);
    const ref = this.db.collection(RESOURCE_FRONTIERS_COLLECTION).doc(docId);
    return this.db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      const existing = snap.exists ? parseFrontier(snap.data()) : null;
      if (existing && existing.expiresAt > params.nowIso && existing.traceId !== params.traceId) {
        log.warn(
          {
            runId: params.runId,
            traceId: params.traceId,
            ownerPersona: params.ownerPersona,
            heldByPersona: existing.ownerPersona,
          },
          'Resource frontier collision rejected'
        );
        return {
          acquired: false,
          reasonCode: 'FRONTIER_COLLISION',
          heldByPersona: existing.ownerPersona,
          heldByTraceId: existing.traceId,
        };
      }
      const lease: ResourceFrontierLease = {
        frontierId: docId,
        userId: params.userId,
        resourceKey: params.resourceKey,
        ownerPersona: params.ownerPersona,
        traceId: params.traceId,
        runId: params.runId,
        epoch: params.epoch,
        acquiredAt: params.nowIso,
        expiresAt: new Date(Date.parse(params.nowIso) + params.ttlMs).toISOString(),
      };
      tx.set(ref, cleanForFirestore(lease));
      return { acquired: true, reasonCode: 'ACQUIRED', lease };
    });
  }

  async releaseFrontier(userId: string, resourceKey: string, traceId: string): Promise<boolean> {
    const docId = encodeFrontierDocId(userId, resourceKey);
    const ref = this.db.collection(RESOURCE_FRONTIERS_COLLECTION).doc(docId);
    return this.db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      const existing = snap.exists ? parseFrontier(snap.data()) : null;
      if (!existing || existing.traceId !== traceId) return false;
      tx.delete(ref);
      return true;
    });
  }

  async pushUndoRecord(record: SagaUndoRecord): Promise<void> {
    const ref = this.db.collection(SAGA_UNDO_RECORDS_COLLECTION).doc(record.undoId);
    await safeSet(ref, record);
  }

  async listUndoRecords(userId: string): Promise<SagaUndoRecord[]> {
    const snap = await this.db
      .collection(SAGA_UNDO_RECORDS_COLLECTION)
      .where('userId', '==', userId)
      .get();
    return snap.docs
      .map((d) => parseUndoRecord(d.data()))
      .filter((r): r is SagaUndoRecord => r !== null)
      .sort((a, b) => a.executedAt.localeCompare(b.executedAt));
  }

  async updateUndoStatus(
    userId: string,
    undoId: string,
    status: SagaUndoRecord['status'],
    compensatedAt?: string
  ): Promise<void> {
    const ref = this.db.collection(SAGA_UNDO_RECORDS_COLLECTION).doc(undoId);
    const snap = await ref.get();
    const existing = snap.exists ? parseUndoRecord(snap.data()) : null;
    if (!existing || existing.userId !== userId) return;
    await safeUpdate(ref, { status, ...(compensatedAt ? { compensatedAt } : {}) });
  }
}
