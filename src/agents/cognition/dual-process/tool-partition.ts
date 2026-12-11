/**
 * Mid-call tool partitioning (inline <350ms vs async background >=350ms),
 * SHA-256 idempotency keys, and out-of-order clause-boundary callback fusion.
 *
 * @module agents/cognition/dual-process/tool-partition
 */
import { createHash } from 'node:crypto';
import {
  buildInsightEnvelope,
  formatEnvelopeForClauseBoundary,
  injectAtClauseBoundary,
  type System2InsightEnvelope,
} from './insight-envelope.js';

const INLINE_TOOL_LATENCY_THRESHOLD_MS = 350;

export type ToolExecutionMode = 'INLINE' | 'ASYNC_BACKGROUND' | 'BLOCKING';
export type HandleStatus = 'in_flight' | 'completed' | 'failed' | 'aborted';

export interface ToolPartitionDescriptor {
  readonly toolName: string;
  readonly estimatedLatencyMs?: number;
  readonly modeOverride?: ToolExecutionMode;
}

export interface AsyncToolExecutionOutput {
  readonly summary: string;
  readonly confidence?: number;
  readonly refId?: string;
}

export interface AsyncToolDispatchRequest {
  readonly toolName: string;
  readonly args: Readonly<Record<string, unknown>>;
  readonly turnNumber: number;
  readonly estimatedLatencyMs?: number;
  readonly modeOverride?: ToolExecutionMode;
  readonly idempotencyKey?: string;
  readonly execute: (signal: AbortSignal) => Promise<AsyncToolExecutionOutput>;
}

export interface AsyncToolDispatchResult {
  readonly mode: ToolExecutionMode;
  readonly handleId: string;
  readonly idempotencyKey: string;
  readonly toolName: string;
  readonly status: HandleStatus;
  readonly deduplicated: boolean;
  readonly latencyMs: number;
  readonly deadAirMs: number;
  readonly conversationalHandle?: string;
  readonly output?: AsyncToolExecutionOutput;
}

export interface PendingToolCallback {
  readonly handleId: string;
  readonly toolName: string;
  readonly turnNumber: number;
  readonly completedAtMs: number;
  readonly arrivedWhileCallerSpeaking: boolean;
  readonly envelope: System2InsightEnvelope;
}

export interface CallbackFusionResult {
  readonly beforeBoundary: string;
  readonly injectedNotes: readonly string[];
  readonly afterBoundary: string;
  readonly boundaryFound: boolean;
  readonly fusedHandleIds: readonly string[];
  readonly arrivedWhileCallerSpeakingCount: number;
}

const DEFAULT_TOOL_MODES: Readonly<Record<string, ToolExecutionMode>> = {
  webSearch: 'ASYNC_BACKGROUND',
  deepResearch: 'ASYNC_BACKGROUND',
  researchTopic: 'ASYNC_BACKGROUND',
  multiCalendarSearch: 'ASYNC_BACKGROUND',
  searchMultipleCalendars: 'ASYNC_BACKGROUND',
  outboundCall: 'ASYNC_BACKGROUND',
  setupOutboundCall: 'ASYNC_BACKGROUND',
  makeOutboundCall: 'ASYNC_BACKGROUND',
  deepAnalysis: 'ASYNC_BACKGROUND',
  analyzeDocuments: 'ASYNC_BACKGROUND',
  plaidCashFlowAnalysis: 'ASYNC_BACKGROUND',
  searchFlights: 'ASYNC_BACKGROUND',
  bookRestaurant: 'ASYNC_BACKGROUND',
  getWeather: 'INLINE',
  lookupContact: 'INLINE',
  listTasks: 'INLINE',
  readCalendar: 'INLINE',
  recallFacts: 'INLINE',
};

const SLOW_TOOL_PATTERN =
  /(?:research|web_?search|multi_?calendar|outbound_?call|deep_?analy|flight|hotel|crawl|browse)/i;

const CONVERSATIONAL_HANDLES: Readonly<Record<string, string>> = {
  research: "I'm digging into that in the background — keep going.",
  calendar: "I'm checking across your calendars right now — go ahead.",
  outbound: "I'm setting up that call in the background — we can keep talking.",
  analysis: "I'm running that deeper breakdown now — tell me more while it runs.",
  default: "I'm on it in the background — keep talking and I'll weave it right in.",
};

function canonicalValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalValue);
  if (value && typeof value === 'object') {
    const sorted: Record<string, unknown> = {};
    for (const k of Object.keys(value as Record<string, unknown>).sort()) {
      sorted[k] = canonicalValue((value as Record<string, unknown>)[k]);
    }
    return sorted;
  }
  return value;
}

/** Deterministic, PII-safe idempotency key derived from (sessionId, toolName, canonical args). */
export function buildIdempotencyKey(
  sessionId: string,
  toolName: string,
  args: Readonly<Record<string, unknown>>
): string {
  const payload = JSON.stringify({ sessionId, toolName, args: canonicalValue(args) });
  const digest = createHash('sha256').update(payload).digest('hex').slice(0, 16);
  return `${toolName}:${digest}`;
}

export function pickConversationalHandle(toolName: string): string {
  if (/research|web|search|flight/i.test(toolName)) return CONVERSATIONAL_HANDLES.research;
  if (/calendar/i.test(toolName)) return CONVERSATIONAL_HANDLES.calendar;
  if (/outbound|call/i.test(toolName)) return CONVERSATIONAL_HANDLES.outbound;
  if (/analy|plaid/i.test(toolName)) return CONVERSATIONAL_HANDLES.analysis;
  return CONVERSATIONAL_HANDLES.default;
}

/** Partitions a mid-call tool into INLINE (<350ms), ASYNC_BACKGROUND (>=350ms), or BLOCKING. */
export function partitionMidCallTool(
  descriptor: ToolPartitionDescriptor,
  overrides?: ReadonlyMap<string, ToolExecutionMode>
): ToolExecutionMode {
  if (descriptor.modeOverride) return descriptor.modeOverride;
  const override = overrides?.get(descriptor.toolName);
  if (override) return override;
  const mapped = DEFAULT_TOOL_MODES[descriptor.toolName];
  if (mapped) return mapped;
  if (descriptor.estimatedLatencyMs !== undefined) {
    return descriptor.estimatedLatencyMs < INLINE_TOOL_LATENCY_THRESHOLD_MS
      ? 'INLINE'
      : 'ASYNC_BACKGROUND';
  }
  return SLOW_TOOL_PATTERN.test(descriptor.toolName) ? 'ASYNC_BACKGROUND' : 'INLINE';
}

/** Builds a standardized dispatch result record. */
export function makeDispatchResult(input: {
  readonly mode: ToolExecutionMode;
  readonly handleId: string;
  readonly idempotencyKey: string;
  readonly toolName: string;
  readonly status: HandleStatus;
  readonly deduplicated?: boolean;
  readonly latencyMs?: number;
  readonly conversationalHandle?: string;
  readonly output?: AsyncToolExecutionOutput;
}): AsyncToolDispatchResult {
  const latencyMs = input.latencyMs ?? 0;
  return {
    mode: input.mode,
    handleId: input.handleId,
    idempotencyKey: input.idempotencyKey,
    toolName: input.toolName,
    status: input.status,
    deduplicated: input.deduplicated ?? false,
    latencyMs,
    deadAirMs: latencyMs,
    ...(input.conversationalHandle && { conversationalHandle: input.conversationalHandle }),
    ...(input.output && { output: input.output }),
  };
}

/** Builds a pending callback entry from a completed background tool execution. */
export function buildPendingToolCallback(input: {
  readonly handleId: string;
  readonly toolName: string;
  readonly turnNumber: number;
  readonly completedAtMs: number;
  readonly arrivedWhileCallerSpeaking: boolean;
  readonly output: AsyncToolExecutionOutput;
}): PendingToolCallback | null {
  const envelope = buildInsightEnvelope({
    id: input.handleId,
    kind: 'lookup_synthesis',
    text: input.output.summary,
    confidence: input.output.confidence ?? 0.9,
    provenance: [
      { source: input.toolName, refId: input.output.refId ?? input.handleId, readOnly: true },
    ],
    createdAtTurn: input.turnNumber,
  });
  if (!envelope) return null;
  return {
    handleId: input.handleId,
    toolName: input.toolName,
    turnNumber: input.turnNumber,
    completedAtMs: input.completedAtMs,
    arrivedWhileCallerSpeaking: input.arrivedWhileCallerSpeaking,
    envelope,
  };
}

/** Fuses a batch of out-of-order tool callbacks at the earliest natural clause boundary. */
export function fuseToolCallbacksAtBoundary(
  spokenBuffer: string,
  batch: readonly PendingToolCallback[]
): CallbackFusionResult {
  const anchor = injectAtClauseBoundary(spokenBuffer, batch[0]!.envelope);
  const injectedNotes = batch.map((cb) => formatEnvelopeForClauseBoundary(cb.envelope));
  const arrivedWhileCallerSpeakingCount = batch.filter(
    (cb) => cb.arrivedWhileCallerSpeaking
  ).length;
  return {
    beforeBoundary: anchor.beforeBoundary,
    injectedNotes,
    afterBoundary: anchor.afterBoundary,
    boundaryFound: anchor.boundaryFound,
    fusedHandleIds: batch.map((cb) => cb.handleId),
    arrivedWhileCallerSpeakingCount,
  };
}
