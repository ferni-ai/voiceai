/**
 * Pino trace-context binding for voice calls and turns.
 *
 * Reads the active W3C trace context from a registered provider (wired on load by
 * `observability/tracing/voice-trace-context`) when `VOICE_DISTRIBUTED_TRACING=on`
 * and returns zero-PII correlation fields (`traceId`, `spanId`, and GCP Cloud Logging
 * `'logging.googleapis.com/trace'` when a valid GCP project ID is configured). Returns
 * a shared empty sentinel with zero allocations and byte-identical log output when no
 * provider is registered, the flag is off, or outside a trace.
 *
 * Kept dependency-free so `safe-logger` never pulls `config/flag-manifest` or
 * higher-layer modules into leaf callers' import graphs.
 *
 * @module utils/logger-trace-context
 */

interface ActiveTraceLogSnapshot {
  readonly traceId: string;
  readonly spanId: string;
}

type TraceLogProvider = () => ActiveTraceLogSnapshot | null;

const GCP_TRACE_FIELD = 'logging.googleapis.com/trace';
const GCP_PROJECT_ID_PATTERN = /^[a-z][a-z0-9-]{2,62}$/;
const TRACE_ID_HEX = /^[0-9a-f]{32}$/;
const SPAN_ID_HEX = /^[0-9a-f]{16}$/;
const ALL_ZERO_TRACE_ID = '00000000000000000000000000000000';
const ALL_ZERO_SPAN_ID = '0000000000000000';
const EMPTY_TRACE_FIELDS: Record<string, unknown> = Object.freeze({});

/**
 * Spread last into a line's fields to keep it out of every trace: the caller's
 * fields win the merge, and pino drops undefined keys, so the line has no
 * traceId, spanId or GCP trace key at all. For counts-only lines that must not
 * join back to a call.
 */
export const UNTRACED_LOG_FIELDS: Readonly<Record<string, undefined>> = Object.freeze({
  traceId: undefined,
  spanId: undefined,
  [GCP_TRACE_FIELD]: undefined,
});

let traceLogProvider: TraceLogProvider | null = null;

/**
 * Registers the active voice trace snapshot provider used by `activeTraceLogFields`.
 * Called by `observability/tracing/voice-trace-context` on module load so `safe-logger`
 * stays decoupled from the tracing and flag-manifest import graphs.
 */
export function registerLoggerTraceProvider(provider: TraceLogProvider | null): void {
  traceLogProvider = provider;
}

function resolveGcpProjectId(env: NodeJS.ProcessEnv = process.env): string | undefined {
  const raw = (env.GOOGLE_CLOUD_PROJECT || env.GCLOUD_PROJECT || env.GCP_PROJECT_ID || '').trim();
  return GCP_PROJECT_ID_PATTERN.test(raw) ? raw : undefined;
}

function isValidHexId(value: string, pattern: RegExp, allZero: string): boolean {
  return pattern.test(value) && value !== allZero;
}

/**
 * Pino `mixin`: returns active W3C trace fields when `VOICE_DISTRIBUTED_TRACING=on`
 * inside a trace context, or the shared empty sentinel otherwise.
 */
export function activeTraceLogFields(): Record<string, unknown> {
  if (traceLogProvider === null) return EMPTY_TRACE_FIELDS;
  const snapshot = traceLogProvider();
  if (snapshot === null) return EMPTY_TRACE_FIELDS;
  const { traceId, spanId } = snapshot;
  if (
    !isValidHexId(traceId, TRACE_ID_HEX, ALL_ZERO_TRACE_ID) ||
    !isValidHexId(spanId, SPAN_ID_HEX, ALL_ZERO_SPAN_ID)
  ) {
    return EMPTY_TRACE_FIELDS;
  }
  const projectId = resolveGcpProjectId();
  if (projectId !== undefined) {
    return {
      traceId,
      spanId,
      [GCP_TRACE_FIELD]: `projects/${projectId}/traces/${traceId}`,
    };
  }
  return { traceId, spanId };
}

/**
 * Pino `mixinMergeStrategy`: zero-allocation pass-through when no trace fields are
 * active so flag-off output is byte-identical; caller fields take precedence on merge.
 */
export function mergeTraceLogFields(mergeObject: object, mixinObject: object): object {
  if (mixinObject === EMPTY_TRACE_FIELDS) return mergeObject;
  return { ...mixinObject, ...mergeObject };
}
