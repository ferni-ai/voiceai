/**
 * Shared immutable types and persistence ports for the durable workflow runtime,
 * Atomix/SagaLLM compensating rollback engine, per-resource frontiers, and
 * executable-contract post-condition verification.
 *
 * @module execution/types
 */

import type { UnifiedActionGate } from '../services/actions/action-gate.js';
import type { ActionProposalRequest } from '../services/actions/action-gate-types.js';
import type { ConfirmationToken } from '../services/actions/action-hash.js';

type DurableRunStatus =
  'pending' | 'running' | 'waiting' | 'completed' | 'compensating' | 'compensated' | 'failed';

type DurableStepStatus =
  | 'pending'
  | 'running'
  | 'waiting'
  | 'completed'
  | 'failed'
  | 'compensated'
  | 'compensation_failed';

interface DurableStepDefinition {
  readonly id: string;
  readonly name: string;
  readonly actionKind: string;
  readonly mutating: boolean;
  /** Optional resource key guarded by a per-resource frontier (e.g. "calendar:slot:2026-12-10T15:00Z"). */
  readonly resourceKey?: string;
  /** Optional fixed wait before running or resuming (supports multi-day waits via Cloud Tasks). */
  readonly delayMs?: number;
  readonly maxAttempts?: number;
}

export interface VettedWorkflowDefinition {
  readonly definitionId: string;
  readonly version: number;
  readonly name: string;
  readonly vetted: true;
  readonly steps: readonly DurableStepDefinition[];
}

export interface DurableStepState {
  readonly stepId: string;
  readonly status: DurableStepStatus;
  readonly idempotencyKey: string;
  readonly attempts: number;
  readonly resourceKey?: string;
  readonly startedAt?: string;
  readonly completedAt?: string;
  readonly wakeAt?: string;
  readonly output?: Record<string, unknown>;
  readonly compensationOutput?: Record<string, unknown>;
  readonly postConditionVerified?: boolean;
  readonly errorCode?: string;
}

export interface DurableWorkflowRun {
  readonly runId: string;
  readonly userId: string;
  readonly definitionId: string;
  readonly definitionVersion: number;
  readonly personaId: string;
  readonly epoch: number;
  readonly traceId: string;
  readonly status: DurableRunStatus;
  readonly currentStepIndex: number;
  readonly steps: readonly DurableStepState[];
  readonly context: Readonly<Record<string, unknown>>;
  readonly wakeAt?: string;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly completedAt?: string;
  readonly failureReason?: string;
}

export interface ResourceFrontierLease {
  readonly frontierId: string;
  readonly userId: string;
  readonly resourceKey: string;
  readonly ownerPersona: string;
  readonly traceId: string;
  readonly runId: string;
  readonly epoch: number;
  readonly acquiredAt: string;
  readonly expiresAt: string;
}

export interface FrontierAcquireResult {
  readonly acquired: boolean;
  readonly reasonCode: 'ACQUIRED' | 'FRONTIER_COLLISION';
  readonly lease?: ResourceFrontierLease;
  readonly heldByPersona?: string;
  readonly heldByTraceId?: string;
}

export interface SagaUndoRecord {
  readonly undoId: string;
  readonly userId: string;
  readonly runId: string;
  readonly traceId: string;
  readonly epoch: number;
  readonly stepId: string;
  readonly actionKind: string;
  readonly resourceKey?: string;
  readonly output?: Record<string, unknown>;
  readonly status: 'available' | 'compensated' | 'failed';
  readonly executedAt: string;
  readonly compensatedAt?: string;
}

export interface PostConditionProbeResult {
  /** True only when actual external/world state reflects the intended mutation. */
  readonly stateMatches: boolean;
  /** Optional deterministic hash of the observed world state for auditability. */
  readonly observedStateHash?: string;
  readonly detailCode?: string;
}

export interface PostConditionVerificationResult {
  readonly verified: boolean;
  readonly reasonCode:
    | 'POST_CONDITION_VERIFIED'
    | 'SILENT_NOOP_DETECTED'
    | 'POST_CONDITION_ERROR'
    | 'VERIFIER_MISSING';
  readonly attempts: number;
  readonly observedStateHash?: string;
}

export interface StepExecutionOutput {
  readonly ok: boolean;
  readonly data?: Record<string, unknown>;
  /** When set, transitions the workflow into durable waiting until this ISO timestamp. */
  readonly waitUntil?: string;
  readonly errorCode?: string;
}

export interface StepExecutionInput {
  readonly run: DurableWorkflowRun;
  readonly step: DurableStepDefinition;
  readonly idempotencyKey: string;
  readonly context: Readonly<Record<string, unknown>>;
}

export interface StepCompensationInput {
  readonly userId: string;
  readonly runId: string;
  readonly traceId: string;
  readonly epoch: number;
  readonly stepId: string;
  readonly actionKind: string;
  readonly resourceKey?: string;
  readonly output?: Record<string, unknown>;
}

export interface StepHandlerSet {
  readonly execute: (input: StepExecutionInput) => Promise<StepExecutionOutput>;
  readonly compensate?: (input: StepCompensationInput) => Promise<Record<string, unknown> | void>;
  readonly verifyPostCondition?: (
    input: StepExecutionInput,
    output: StepExecutionOutput
  ) => Promise<PostConditionProbeResult>;
  readonly actionProposal?: (
    input: StepExecutionInput
  ) => { readonly request: ActionProposalRequest; readonly token?: ConfirmationToken } | null;
}

interface CloudTaskWakeupRequest {
  readonly userId: string;
  readonly runId: string;
  readonly traceId: string;
  readonly epoch: number;
  readonly wakeAt: string;
}

export interface CloudTaskScheduler {
  readonly scheduleWakeup: (req: CloudTaskWakeupRequest) => Promise<{ readonly taskId: string }>;
}

export interface DurableExecutionPersistence {
  readonly saveRun: (run: DurableWorkflowRun, expectedEpoch?: number) => Promise<boolean>;
  readonly getRun: (userId: string, runId: string) => Promise<DurableWorkflowRun | null>;
  readonly listUserRuns: (userId: string) => Promise<DurableWorkflowRun[]>;
  readonly listDueRuns: (nowIso: string, limit: number) => Promise<DurableWorkflowRun[]>;
  readonly acquireFrontier: (params: {
    readonly userId: string;
    readonly resourceKey: string;
    readonly ownerPersona: string;
    readonly traceId: string;
    readonly runId: string;
    readonly epoch: number;
    readonly nowIso: string;
    readonly ttlMs: number;
  }) => Promise<FrontierAcquireResult>;
  readonly releaseFrontier: (
    userId: string,
    resourceKey: string,
    traceId: string
  ) => Promise<boolean>;
  readonly pushUndoRecord: (record: SagaUndoRecord) => Promise<void>;
  readonly listUndoRecords: (userId: string) => Promise<SagaUndoRecord[]>;
  readonly updateUndoStatus: (
    userId: string,
    undoId: string,
    status: SagaUndoRecord['status'],
    compensatedAt?: string
  ) => Promise<void>;
}

export interface SagaExecutionResult {
  readonly ok: boolean;
  readonly reasonCode:
    | 'COMPLETED'
    | 'WAITING'
    | 'COMPENSATED'
    | 'COMPENSATION_PARTIAL'
    | 'FAILED_NO_COMPENSATION'
    | 'FRONTIER_COLLISION'
    | 'SILENT_NOOP_DETECTED'
    | 'ACTION_GATE_DENIED'
    | 'EPOCH_CONFLICT';
  readonly run: DurableWorkflowRun;
  readonly compensatedStepIds: readonly string[];
  readonly failedStepId?: string;
}

export interface ExecuteSagaParams {
  readonly definition: VettedWorkflowDefinition;
  readonly run: DurableWorkflowRun;
  readonly handlers: Readonly<Record<string, StepHandlerSet>>;
  readonly enableCompensation: boolean;
  readonly requirePostConditionForMutations?: boolean;
  readonly actionGate?: UnifiedActionGate;
}
