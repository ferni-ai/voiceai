/**
 * Non-blocking mid-call tool dispatcher with strict idempotency keys,
 * safety-abort cancellation, and out-of-order clause-boundary callback fusion.
 *
 * Off by default (NON_BLOCKING_ASYNC_TOOLS).
 *
 * @module agents/cognition/dual-process/async-tool-dispatcher
 */
import { flagOn, type Env } from '../../../config/env-flag.js';
import { createLogger } from '../../../utils/safe-logger.js';
import {
  buildIdempotencyKey,
  buildPendingToolCallback,
  fuseToolCallbacksAtBoundary,
  makeDispatchResult,
  partitionMidCallTool,
  pickConversationalHandle,
  type AsyncToolDispatchRequest,
  type AsyncToolDispatchResult,
  type CallbackFusionResult,
  type HandleStatus,
  type PendingToolCallback,
  type ToolExecutionMode,
} from './tool-partition.js';

const log = createLogger({ module: 'AsyncToolDispatcher' });

interface HandleRecord {
  readonly handleId: string;
  readonly idempotencyKey: string;
  readonly toolName: string;
  readonly turnNumber: number;
  readonly controller: AbortController;
  status: HandleStatus;
}

export function nonBlockingAsyncToolsEnabled(env: Env = process.env): boolean {
  return flagOn('NON_BLOCKING_ASYNC_TOOLS', env);
}

export class AsyncToolDispatcher {
  private readonly sessionId: string;
  private readonly now: () => number;
  private readonly modeOverrides: ReadonlyMap<string, ToolExecutionMode>;
  private readonly onCallbackReady: ((handleId: string) => void) | undefined;

  private seq = 0;
  private callerSpeaking = false;
  private safetyAborted = false;
  private readonly inFlightByKey = new Map<string, HandleRecord>();
  private readonly pendingCallbacks: PendingToolCallback[] = [];
  private readonly inFlightPromises = new Set<Promise<void>>();
  private counters = {
    dispatchedInline: 0,
    dispatchedAsync: 0,
    dispatchedBlocking: 0,
    deduplicated: 0,
    completed: 0,
    fused: 0,
    aborted: 0,
  };

  constructor(opts: {
    readonly sessionId: string;
    readonly now?: () => number;
    readonly modeOverrides?: ReadonlyMap<string, ToolExecutionMode>;
    readonly onCallbackReady?: (handleId: string) => void;
  }) {
    this.sessionId = opts.sessionId;
    this.now = opts.now ?? Date.now;
    this.modeOverrides = opts.modeOverrides ?? new Map();
    this.onCallbackReady = opts.onCallbackReady;
  }

  setCallerSpeaking(speaking: boolean): void {
    this.callerSpeaking = speaking;
  }

  hasInFlightTools(): boolean {
    for (const rec of this.inFlightByKey.values()) if (rec.status === 'in_flight') return true;
    return false;
  }

  pendingCallbackCount(): number {
    return this.pendingCallbacks.length;
  }

  /** Dispatches an inline or non-blocking async tool with strict idempotency enforcement. */
  async dispatch(request: AsyncToolDispatchRequest): Promise<AsyncToolDispatchResult> {
    const startedAt = this.now();
    const idempotencyKey =
      request.idempotencyKey ?? buildIdempotencyKey(this.sessionId, request.toolName, request.args);

    const existing = this.inFlightByKey.get(idempotencyKey);
    if (existing && existing.status === 'in_flight') {
      this.counters.deduplicated++;
      log.info(
        { sessionId: this.sessionId, handleId: existing.handleId, toolName: request.toolName },
        'ASYNC_TOOL_DEDUPLICATED'
      );
      return makeDispatchResult({
        mode: 'ASYNC_BACKGROUND',
        handleId: existing.handleId,
        idempotencyKey,
        toolName: request.toolName,
        status: 'in_flight',
        deduplicated: true,
        conversationalHandle: pickConversationalHandle(request.toolName),
      });
    }

    const mode = partitionMidCallTool(request, this.modeOverrides);
    const handleId = `tool_${request.turnNumber}_${++this.seq}`;
    const controller = new AbortController();

    if (this.safetyAborted) {
      this.counters.aborted++;
      return makeDispatchResult({
        mode,
        handleId,
        idempotencyKey,
        toolName: request.toolName,
        status: 'aborted',
      });
    }

    if (mode === 'INLINE' || mode === 'BLOCKING') {
      if (mode === 'INLINE') this.counters.dispatchedInline++;
      else this.counters.dispatchedBlocking++;
      const output = await request.execute(controller.signal);
      const elapsed = Math.max(0, this.now() - startedAt);
      this.counters.completed++;
      log.info(
        { sessionId: this.sessionId, handleId, toolName: request.toolName, mode, elapsed },
        'MID_CALL_TOOL_SYNC_DONE'
      );
      return makeDispatchResult({
        mode,
        handleId,
        idempotencyKey,
        toolName: request.toolName,
        status: controller.signal.aborted ? 'aborted' : 'completed',
        latencyMs: elapsed,
        output,
      });
    }

    this.counters.dispatchedAsync++;
    const record: HandleRecord = {
      handleId,
      idempotencyKey,
      toolName: request.toolName,
      turnNumber: request.turnNumber,
      controller,
      status: 'in_flight',
    };
    this.inFlightByKey.set(idempotencyKey, record);
    this.launchBackground(record, request);

    const deadAirMs = Math.max(0, this.now() - startedAt);
    log.info(
      { sessionId: this.sessionId, handleId, toolName: request.toolName, mode, deadAirMs },
      'ASYNC_TOOL_DISPATCHED'
    );
    return makeDispatchResult({
      mode,
      handleId,
      idempotencyKey,
      toolName: request.toolName,
      status: 'in_flight',
      latencyMs: deadAirMs,
      conversationalHandle: pickConversationalHandle(request.toolName),
    });
  }

  private launchBackground(record: HandleRecord, request: AsyncToolDispatchRequest): void {
    const task = request
      .execute(record.controller.signal)
      .then((output) => {
        if (record.controller.signal.aborted || this.safetyAborted) {
          record.status = 'aborted';
          return;
        }
        record.status = 'completed';
        this.counters.completed++;
        const callback = buildPendingToolCallback({
          handleId: record.handleId,
          toolName: record.toolName,
          turnNumber: record.turnNumber,
          completedAtMs: this.now(),
          arrivedWhileCallerSpeaking: this.callerSpeaking,
          output,
        });
        if (callback) {
          this.pendingCallbacks.push(callback);
          this.onCallbackReady?.(record.handleId);
        }
        log.info(
          {
            sessionId: this.sessionId,
            handleId: record.handleId,
            toolName: record.toolName,
            callerSpeaking: this.callerSpeaking,
            queueDepth: this.pendingCallbacks.length,
          },
          'ASYNC_TOOL_CALLBACK_QUEUED'
        );
      })
      .catch((error: unknown) => {
        record.status = record.controller.signal.aborted ? 'aborted' : 'failed';
        log.warn(
          {
            sessionId: this.sessionId,
            handleId: record.handleId,
            toolName: record.toolName,
            aborted: record.controller.signal.aborted,
            errorName: error instanceof Error ? error.name : 'unknown',
          },
          'ASYNC_TOOL_EXECUTION_ENDED'
        );
      })
      .finally(() => {
        if (this.inFlightByKey.get(record.idempotencyKey) === record) {
          this.inFlightByKey.delete(record.idempotencyKey);
        }
        this.inFlightPromises.delete(task);
      });
    this.inFlightPromises.add(task);
  }

  /** Fuses completed out-of-order callbacks at the earliest natural clause boundary. */
  drainCallbacksAtClauseBoundary(spokenBuffer: string): CallbackFusionResult | null {
    if (this.callerSpeaking || this.safetyAborted || this.pendingCallbacks.length === 0)
      return null;
    const batch = this.pendingCallbacks.splice(0, this.pendingCallbacks.length);
    const fused = fuseToolCallbacksAtBoundary(spokenBuffer, batch);
    this.counters.fused += batch.length;
    log.info(
      {
        sessionId: this.sessionId,
        fusedCount: batch.length,
        boundaryFound: fused.boundaryFound,
        arrivedWhileCallerSpeakingCount: fused.arrivedWhileCallerSpeakingCount,
      },
      'ASYNC_TOOL_CALLBACKS_FUSED'
    );
    return fused;
  }

  /** Immediately aborts all in-flight background tools and clears pending callbacks. */
  abortAll(reason: string): number {
    this.safetyAborted = true;
    let abortedCount = 0;
    for (const record of this.inFlightByKey.values()) {
      if (record.status === 'in_flight') {
        record.status = 'aborted';
        record.controller.abort();
        abortedCount++;
      }
    }
    this.inFlightByKey.clear();
    this.pendingCallbacks.length = 0;
    this.counters.aborted += abortedCount;
    log.info({ sessionId: this.sessionId, abortedCount, reason }, 'ASYNC_TOOL_DISPATCHER_ABORTED');
    return abortedCount;
  }

  abortOnSafetySignal(action: string | undefined): boolean {
    if (!action || action === 'pass') return false;
    this.abortAll('loop1_safety_abort');
    return true;
  }

  async settleInFlight(): Promise<void> {
    await Promise.allSettled([...this.inFlightPromises]);
  }

  stats() {
    return {
      ...this.counters,
      inFlight: this.inFlightByKey.size,
      pendingCallbacks: this.pendingCallbacks.length,
    };
  }
}
