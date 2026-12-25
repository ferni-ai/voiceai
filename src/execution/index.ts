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
import type {
  DurableWorkflowRun,
  SagaExecutionResult,
  StepCompensationInput,
  StepHandlerSet,
} from './types.js';
import type { UndoActionResult } from './undo-stack.js';
import { AIWorkflowStore, InMemoryExecutionStore } from './workflow-store.js';

export { DurableWorkflowRunner, isDurableWorkflowEngineEnabled, isSagaCompensatingRollbackEnabled };
export type { DurableAppointmentRecord };

type UndoCompensator = (input: StepCompensationInput) => Promise<Record<string, unknown> | void>;

let sharedRunner: DurableWorkflowRunner | null = null;
const MAX_TRACKED_ERRAND_COMPENSATORS = 500;
const errandRunCompensators = new Map<string, UndoCompensator>();

async function compensateDurableSideEffects(
  input: StepCompensationInput
): Promise<Record<string, unknown>> {
  const custom = errandRunCompensators.get(input.runId);
  if (custom) {
    errandRunCompensators.delete(input.runId);
    const out = await custom(input);
    return { compensatedBy: 'errand_handler', ...(out ?? {}) };
  }
  const output = input.output ?? {};
  const cancelled: Record<string, unknown> = { rolledBack: true, stepId: input.stepId };
  let reversed = false;
  if (typeof output.appointmentId === 'string' && output.appointmentId) {
    const existingStore = getDurableAppointmentsStore();
    const store = existingStore.getCached(output.appointmentId)
      ? existingStore
      : getDurableAppointmentsPort();
    const appt = await store.getById(output.appointmentId);
    if (appt && appt.userId === input.userId) {
      await store.save({ ...appt, status: 'cancelled', updatedAt: new Date().toISOString() });
      cancelled.cancelledAppointmentId = appt.id;
      reversed = true;
    }
  }
  if (typeof output.projectId === 'string' && output.projectId) {
    const store = getDurableProjectsPort();
    const projects = await store.listForUser(input.userId);
    const idx = projects.findIndex((p) => p.id === output.projectId);
    if (idx >= 0) {
      const updated = projects.map((p) =>
        p.id === output.projectId
          ? { ...p, status: 'cancelled' as const, updatedAt: new Date().toISOString() }
          : p
      );
      await store.saveUserProjects(input.userId, updated);
      cancelled.cancelledProjectId = output.projectId;
      reversed = true;
    }
  }
  if (!reversed) {
    throw new Error('NOTHING_TO_UNDO');
  }
  return cancelled;
}

const DEFAULT_UNDO_COMPENSATORS: Readonly<Record<string, UndoCompensator>> = {
  errand_effect: compensateDurableSideEffects,
  appointment_book: compensateDurableSideEffects,
  project_create: compensateDurableSideEffects,
};

type DurableHandlerResolver = (run: DurableWorkflowRun) => Readonly<Record<string, StepHandlerSet>>;
const registeredDurableHandlers = new Map<string, DurableHandlerResolver>();
const MAX_TRACKED_RUN_HANDLERS = 250;
const runScopedDurableHandlers = new Map<string, Readonly<Record<string, StepHandlerSet>>>();

/**
 * Registers step handlers for a durable workflow definition so background ticks
 * (`processDueRuns`) can resume waiting runs without failing with HANDLER_MISSING.
 */
function registerDurableRunHandlers(definitionId: string, resolver: DurableHandlerResolver): void {
  if (!definitionId) return;
  registeredDurableHandlers.set(definitionId, resolver);
}

/**
 * Resolves step handlers for a due durable workflow run. Returns `{}` when this
 * process has no handlers for the run's definition so `processDueRuns` skips it
 * instead of failing the run.
 */
export function resolveRegisteredDurableHandlers(
  run: DurableWorkflowRun
): Readonly<Record<string, StepHandlerSet>> {
  const runSpecific = runScopedDurableHandlers.get(run.runId);
  if (runSpecific) return runSpecific;
  const resolver = registeredDurableHandlers.get(run.definitionId);
  return resolver ? resolver(run) : {};
}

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
 * Passes the built-in compensating handlers for durable errand, routine,
 * appointment, and project mutations (plus any caller-supplied compensators).
 */
export async function undoUserLastAction(
  userId: string,
  extraCompensators: Readonly<Record<string, UndoCompensator>> = {}
): Promise<UndoActionResult> {
  const runner = getSharedDurableWorkflowRunner();
  return runner.undoLastAction(userId, { ...DEFAULT_UNDO_COMPENSATORS, ...extraCompensators });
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
  /** Gets the whole planned step (next state, events, effects) so it can be saved as one write. */
  readonly dispatchEffect: (planned: ReturnType<typeof runErrandRules>) => Promise<{
    readonly ok: boolean;
    readonly waitUntil?: string;
    readonly data?: Record<string, unknown>;
  }>;
  readonly verifyEffect?: StepHandlerSet['verifyPostCondition'];
  readonly compensateEffect?: StepHandlerSet['compensate'];
}): Promise<SagaExecutionResult> {
  const runner = params.runner ?? getSharedDurableWorkflowRunner();
  let evaluated: ReturnType<typeof runErrandRules> | null = null;

  const handlers: Readonly<Record<string, StepHandlerSet>> = {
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
        if (!evaluated) return { ok: false, errorCode: 'ERRAND_NOT_PLANNED' };
        const out = await params.dispatchEffect(evaluated);
        return {
          ok: out.ok,
          waitUntil: out.waitUntil,
          data: out.data,
        };
      },
      verifyPostCondition: params.verifyEffect,
      compensate: params.compensateEffect,
    },
  };

  registerDurableRunHandlers(
    'errand-durable-v1',
    (run) => runScopedDurableHandlers.get(run.runId) ?? {}
  );

  const result = await runner.startRun({
    userId: params.errand.userId,
    definitionId: 'errand-durable-v1',
    definitionVersion: 1,
    personaId: 'ferni',
    initialContext: {
      errandId: params.errand.id,
      stepVersion: params.errand.stepVersion,
    },
    handlers,
  });
  if (result.reasonCode === 'WAITING') {
    runScopedDurableHandlers.set(result.run.runId, handlers);
    if (runScopedDurableHandlers.size > MAX_TRACKED_RUN_HANDLERS) {
      const oldest = runScopedDurableHandlers.keys().next().value;
      if (oldest) runScopedDurableHandlers.delete(oldest);
    }
  } else {
    runScopedDurableHandlers.delete(result.run.runId);
  }
  if (result.ok && params.compensateEffect) {
    errandRunCompensators.set(result.run.runId, params.compensateEffect);
    if (errandRunCompensators.size > MAX_TRACKED_ERRAND_COMPENSATORS) {
      const oldest = errandRunCompensators.keys().next().value;
      if (oldest) errandRunCompensators.delete(oldest);
    }
  }
  return result;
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
