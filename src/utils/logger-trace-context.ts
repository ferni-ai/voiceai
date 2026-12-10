/**
 * Pino trace-context binding for voice calls and turns.
 *
 * Reads the active W3C trace context from AsyncLocalStorage (`getActiveVoiceTrace`)
 * when `VOICE_DISTRIBUTED_TRACING=on` and returns zero-PII correlation fields
 * (`traceId`, `spanId`, and GCP Cloud Logging `'logging.googleapis.com/trace'` when
 * a valid GCP project ID is configured). Returns a shared empty sentinel with zero
 * allocations and byte-identical log output when the flag is off or outside a trace.
 *
 * @module utils/logger-trace-context
 */
import {
  getActiveVoiceTrace,
  isValidSpanId,
  isValidTraceId,
} from '../observability/tracing/voice-trace-context.js';

const GCP_TRACE_FIELD = 'logging.googleapis.com/trace';
const GCP_PROJECT_ID_PATTERN = /^[a-z][a-z0-9-]{2,62}$/;
const EMPTY_TRACE_FIELDS: Record<string, unknown> = Object.freeze({});

function resolveGcpProjectId(env: NodeJS.ProcessEnv = process.env): string | undefined {
  const raw = (env.GOOGLE_CLOUD_PROJECT || env.GCLOUD_PROJECT || env.GCP_PROJECT_ID || '').trim();
  return GCP_PROJECT_ID_PATTERN.test(raw) ? raw : undefined;
}

/**
 * Pino `mixin`: returns active W3C trace fields when `VOICE_DISTRIBUTED_TRACING=on`
 * inside a trace context, or the shared empty sentinel otherwise.
 */
export function activeTraceLogFields(): Record<string, unknown> {
  const ctx = getActiveVoiceTrace();
  if (ctx.noop) return EMPTY_TRACE_FIELDS;
  const spanId = ctx.turnSpanId ?? ctx.rootSpanId;
  if (!isValidTraceId(ctx.callTraceId) || !isValidSpanId(spanId)) return EMPTY_TRACE_FIELDS;
  const projectId = resolveGcpProjectId();
  if (projectId !== undefined) {
    return {
      traceId: ctx.callTraceId,
      spanId,
      [GCP_TRACE_FIELD]: `projects/${projectId}/traces/${ctx.callTraceId}`,
    };
  }
  return { traceId: ctx.callTraceId, spanId };
}

/**
 * Pino `mixinMergeStrategy`: zero-allocation pass-through when no trace fields are
 * active so flag-off output is byte-identical; caller fields take precedence on merge.
 */
export function mergeTraceLogFields(mergeObject: object, mixinObject: object): object {
  if (mixinObject === EMPTY_TRACE_FIELDS) return mergeObject;
  return { ...mixinObject, ...mergeObject };
}
