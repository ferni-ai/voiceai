/**
 * Public entry point for Durable Workflows, Atomix/SagaLLM Compensating Rollbacks,
 * Per-Resource Locking Frontiers, Executable-Contract Post-Condition Verification,
 * and Durable Store Bridges.
 *
 * @module execution
 */

import type { Firestore } from '@google-cloud/firestore';
import { getFirestoreDb } from '../utils/firestore-utils.js';
import { UnifiedActionGate } from '../services/actions/action-gate.js';
import {
  step as runErrandRules,
  type Errand,
  type Signal,
  type StepContext,
} from '../services/errands/index.js';
import {
  getDurableAppointmentsStore,
  type DurableAppointmentRecord,
  type DurableAppointmentsStore,
} from '../services/stores/appointments-store.js';
import {
  getDurableProjectsStore,
  type DurableProjectsStore,
} from '../services/stores/projects-store.js';
import {
  DurableWorkflowRunner,
  isDurableWorkflowEngineEnabled,
  isSagaCompensatingRollbackEnabled,
} from './durable-runner.js';
import { FirestoreExecutionStore } from './firestore-execution-store.js';
import type { SagaExecutionResult, StepHandlerSet } from './types.js';
import { AIWorkflowStore, InMemoryExecutionStore } from './workflow-store.js';

export { DurableWorkflowRunner, isDurableWorkflowEngineEnabled, isSagaCompensatingRollbackEnabled };
export type { DurableAppointmentRecord };

let sharedRunner: DurableWorkflowRunner | null = null;

/**
 * Returns the shared DurableWorkflowRunner, backing persistence with Firestore
 * when initialized and falling back to InMemoryExecutionStore otherwise.
 */
export function getSharedDurableWorkflowRunner(db?: Firestore | null): DurableWorkflowRunner {
  const actionGate = new UnifiedActionGate();
  const requirePostConditionForMutations = isSagaCompensatingRollbackEnabled();
  if (db !== undefined) {
    const persistence = db ? new FirestoreExecutionStore(db) : new InMemoryExecutionStore();
    sharedRunner = new DurableWorkflowRunner({
      workflowStore: new AIWorkflowStore(),
      persistence,
      actionGate,
      requirePostConditionForMutations,
    });
    return sharedRunner;
  }
  if (!sharedRunner) {
    const activeDb = getFirestoreDb();
    const persistence = activeDb
      ? new FirestoreExecutionStore(activeDb)
      : new InMemoryExecutionStore();
    sharedRunner = new DurableWorkflowRunner({
      workflowStore: new AIWorkflowStore(),
      persistence,
      actionGate,
      requirePostConditionForMutations,
    });
  }
  return sharedRunner;
}

/**
 * Undo the most recent Saga-backed reversible action for a user ("undo that").
 */
export async function undoUserLastAction(userId: string) {
  const runner = getSharedDurableWorkflowRunner();
  return runner.undoLastAction(userId, {});
}

/**
 * Bridge an errand rule step through the durable workflow runner so errand
 * state transitions and mutating effects inherit (epoch, traceId), idempotency,
 * post-condition verification, and compensating rollback semantics.
 */
export async function executeErrandThroughDurableRunner(params: {
  readonly runner?: DurableWorkflowRunner;
  readonly errand: Errand;
  readonly signal: Signal;
  readonly stepContext: StepContext;
  readonly dispatchEffect: (effects: ReturnType<typeof runErrandRules>['effects']) => Promise<{
    readonly ok: boolean;
    readonly waitUntil?: string;
    readonly data?: Record<string, unknown>;
  }>;
  readonly verifyEffect?: StepHandlerSet['verifyPostCondition'];
  readonly compensateEffect?: StepHandlerSet['compensate'];
}): Promise<SagaExecutionResult> {
  const runner = params.runner ?? getSharedDurableWorkflowRunner();
  let evaluated: ReturnType<typeof runErrandRules> | null = null;

  return runner.startRun({
    userId: params.errand.userId,
    definitionId: 'errand-durable-v1',
    definitionVersion: 1,
    personaId: 'ferni',
    initialContext: {
      errandId: params.errand.id,
      stepVersion: params.errand.stepVersion,
    },
    handlers: {
      plan: {
        execute: async () => {
          evaluated = runErrandRules(params.errand, params.signal, params.stepContext);
          return {
            ok: true,
            data: {
              nextState: evaluated.next.state,
              effectCount: evaluated.effects.length,
              eventCount: evaluated.events.length,
            },
          };
        },
      },
      dispatch: {
        execute: async () => {
          const out = await params.dispatchEffect(evaluated?.effects ?? []);
          return {
            ok: out.ok,
            waitUntil: out.waitUntil,
            data: out.data,
          };
        },
        verifyPostCondition: params.verifyEffect,
        compensate: params.compensateEffect,
      },
    },
  });
}

/**
 * L3-safe bridge to the Firestore-backed appointments store (L1).
 */
export function getDurableAppointmentsPort(db?: Firestore | null): DurableAppointmentsStore {
  if (db !== undefined) return getDurableAppointmentsStore(db);
  const existing = getDurableAppointmentsStore();
  if (existing.hasDb) return existing;
  const activeDb = getFirestoreDb();
  return activeDb ? getDurableAppointmentsStore(activeDb) : existing;
}

/**
 * L3-safe bridge to the Firestore-backed projects store (L1).
 */
export function getDurableProjectsPort(db?: Firestore | null): DurableProjectsStore {
  if (db !== undefined) return getDurableProjectsStore(db);
  const existing = getDurableProjectsStore();
  if (existing.hasDb) return existing;
  const activeDb = getFirestoreDb();
  return activeDb ? getDurableProjectsStore(activeDb) : existing;
}
