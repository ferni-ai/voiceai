/**
 * AI Workflow Store & In-Memory Execution Persistence Adapter.
 *
 * Maintains vetted deterministic workflow definitions and provides an
 * in-memory DurableExecutionPersistence adapter for local/unit execution.
 *
 * @module execution/workflow-store
 */

import { createLogger } from '../utils/safe-logger.js';
import type {
  DurableExecutionPersistence,
  DurableWorkflowRun,
  FrontierAcquireResult,
  ResourceFrontierLease,
  SagaUndoRecord,
  VettedWorkflowDefinition,
} from './types.js';

const log = createLogger({ module: 'execution-workflow-store' });

const SAFE_ID_RE = /^[A-Za-z0-9._:-]{1,128}$/;

function validateDefinition(def: VettedWorkflowDefinition): void {
  if (!def.vetted) {
    throw new Error('Workflow definition must be explicitly vetted');
  }
  if (!SAFE_ID_RE.test(def.definitionId) || !Number.isInteger(def.version) || def.version < 1) {
    throw new Error('Invalid workflow definition id or version');
  }
  if (def.steps.length === 0) {
    throw new Error('Workflow definition must declare at least one step');
  }
  const seen = new Set<string>();
  for (const step of def.steps) {
    if (!SAFE_ID_RE.test(step.id)) {
      throw new Error(`Invalid step id: ${step.id}`);
    }
    if (seen.has(step.id)) {
      throw new Error(`Duplicate step id in workflow definition: ${step.id}`);
    }
    seen.add(step.id);
  }
}

const BUILTIN_VETTED_DEFINITIONS: readonly VettedWorkflowDefinition[] = [
  {
    definitionId: 'errand-durable-v1',
    version: 1,
    name: 'Durable Errand Execution',
    vetted: true,
    steps: [
      { id: 'plan', name: 'Plan errand step', actionKind: 'errand_plan', mutating: false },
      {
        id: 'dispatch',
        name: 'Dispatch errand effect',
        actionKind: 'errand_effect',
        mutating: true,
      },
    ],
  },
  {
    definitionId: 'routine-schedule-v1',
    version: 1,
    name: 'Scheduled Routine Workflow',
    vetted: true,
    steps: [
      {
        id: 'evaluate',
        name: 'Evaluate routine conditions',
        actionKind: 'routine_eval',
        mutating: false,
      },
      { id: 'execute', name: 'Execute routine step', actionKind: 'routine_exec', mutating: true },
    ],
  },
];

/**
 * Registry of vetted deterministic workflow definitions keyed by (definitionId, version).
 */
export class AIWorkflowStore {
  private readonly definitions = new Map<string, VettedWorkflowDefinition>();

  constructor(seed: readonly VettedWorkflowDefinition[] = BUILTIN_VETTED_DEFINITIONS) {
    for (const def of seed) {
      this.registerDefinition(def);
    }
  }

  private keyOf(definitionId: string, version: number): string {
    return `${definitionId}@${version}`;
  }

  registerDefinition(definition: VettedWorkflowDefinition): void {
    validateDefinition(definition);
    const key = this.keyOf(definition.definitionId, definition.version);
    this.definitions.set(key, definition);
    log.info(
      {
        definitionId: definition.definitionId,
        version: definition.version,
        stepCount: definition.steps.length,
      },
      'Vetted workflow definition registered'
    );
  }

  getDefinition(definitionId: string, version?: number): VettedWorkflowDefinition | null {
    if (version !== undefined) {
      return this.definitions.get(this.keyOf(definitionId, version)) ?? null;
    }
    let latest: VettedWorkflowDefinition | null = null;
    for (const def of this.definitions.values()) {
      if (def.definitionId === definitionId && (!latest || def.version > latest.version)) {
        latest = def;
      }
    }
    return latest;
  }

  requireVettedDefinition(definitionId: string, version?: number): VettedWorkflowDefinition {
    const found = this.getDefinition(definitionId, version);
    if (!found || !found.vetted) {
      log.warn(
        { definitionId, version: version ?? 'latest' },
        'Unvetted or missing workflow definition'
      );
      throw new Error(`Vetted workflow definition not found: ${definitionId}`);
    }
    return found;
  }

  listDefinitions(): readonly VettedWorkflowDefinition[] {
    return [...this.definitions.values()];
  }
}

/**
 * In-memory DurableExecutionPersistence adapter with optimistic epoch checks,
 * per-resource locking frontiers, and durable undo stack semantics.
 */
export class InMemoryExecutionStore implements DurableExecutionPersistence {
  private readonly runs = new Map<string, DurableWorkflowRun>();
  private readonly frontiers = new Map<string, ResourceFrontierLease>();
  private readonly undos = new Map<string, SagaUndoRecord[]>();

  private runKey(userId: string, runId: string): string {
    return `${userId}::${runId}`;
  }

  private frontierKey(userId: string, resourceKey: string): string {
    return `${userId}::${resourceKey}`;
  }

  async saveRun(run: DurableWorkflowRun, expectedEpoch?: number): Promise<boolean> {
    const key = this.runKey(run.userId, run.runId);
    const existing = this.runs.get(key);
    if (expectedEpoch !== undefined && existing && existing.epoch !== expectedEpoch) {
      return false;
    }
    this.runs.set(key, structuredClone(run));
    return true;
  }

  async getRun(userId: string, runId: string): Promise<DurableWorkflowRun | null> {
    const found = this.runs.get(this.runKey(userId, runId));
    return found ? structuredClone(found) : null;
  }

  async listUserRuns(userId: string): Promise<DurableWorkflowRun[]> {
    return [...this.runs.values()]
      .filter((r) => r.userId === userId)
      .map((r) => structuredClone(r));
  }

  async listDueRuns(nowIso: string, limit: number): Promise<DurableWorkflowRun[]> {
    return [...this.runs.values()]
      .filter((r) => r.status === 'waiting' && r.wakeAt !== undefined && r.wakeAt <= nowIso)
      .sort((a, b) => (a.wakeAt ?? '').localeCompare(b.wakeAt ?? ''))
      .slice(0, limit)
      .map((r) => structuredClone(r));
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
    const key = this.frontierKey(params.userId, params.resourceKey);
    const existing = this.frontiers.get(key);
    if (existing && existing.expiresAt > params.nowIso && existing.traceId !== params.traceId) {
      return {
        acquired: false,
        reasonCode: 'FRONTIER_COLLISION',
        heldByPersona: existing.ownerPersona,
        heldByTraceId: existing.traceId,
      };
    }
    const expiresAt = new Date(Date.parse(params.nowIso) + params.ttlMs).toISOString();
    const lease: ResourceFrontierLease = {
      frontierId: `${params.userId}_${Buffer.from(params.resourceKey).toString('base64url')}`,
      userId: params.userId,
      resourceKey: params.resourceKey,
      ownerPersona: params.ownerPersona,
      traceId: params.traceId,
      runId: params.runId,
      epoch: params.epoch,
      acquiredAt: params.nowIso,
      expiresAt,
    };
    this.frontiers.set(key, lease);
    return { acquired: true, reasonCode: 'ACQUIRED', lease };
  }

  async releaseFrontier(userId: string, resourceKey: string, traceId: string): Promise<boolean> {
    const key = this.frontierKey(userId, resourceKey);
    const existing = this.frontiers.get(key);
    if (!existing || existing.traceId !== traceId) return false;
    this.frontiers.delete(key);
    return true;
  }

  async pushUndoRecord(record: SagaUndoRecord): Promise<void> {
    const list = this.undos.get(record.userId) ?? [];
    list.push(structuredClone(record));
    this.undos.set(record.userId, list);
  }

  async listUndoRecords(userId: string): Promise<SagaUndoRecord[]> {
    return (this.undos.get(userId) ?? []).map((r) => structuredClone(r));
  }

  async updateUndoStatus(
    userId: string,
    undoId: string,
    status: SagaUndoRecord['status'],
    compensatedAt?: string
  ): Promise<void> {
    const list = this.undos.get(userId);
    if (!list) return;
    const idx = list.findIndex((r) => r.undoId === undoId);
    if (idx === -1) return;
    list[idx] = { ...list[idx], status, compensatedAt };
  }

  clearUser(userId: string): void {
    for (const [k, v] of this.runs) if (v.userId === userId) this.runs.delete(k);
    for (const [k, v] of this.frontiers) if (v.userId === userId) this.frontiers.delete(k);
    this.undos.delete(userId);
  }
}
