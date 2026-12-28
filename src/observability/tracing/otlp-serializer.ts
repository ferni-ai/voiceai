/**
 * Deterministic trace sampling and OTLP/HTTP JSON serialization for GCP Cloud Trace.
 */
import type { VoiceSpan, VoiceSpanSampledReason } from './voice-span-recorder.js';

export const DEFAULT_SAMPLE_RATE = 0.1;
export const DEFAULT_SLOW_TURN_MS = 2000;
const UINT32_SPACE = 0x1_0000_0000;

export interface SamplingConfig {
  readonly baselineRate: number;
  readonly slowTurnThresholdMs: number;
}

export interface QueuedSpan {
  readonly span: VoiceSpan;
  readonly sampledReason: VoiceSpanSampledReason;
}

interface OtlpKeyValue {
  readonly key: string;
  readonly value:
    | { readonly stringValue: string }
    | { readonly intValue: string }
    | { readonly doubleValue: number }
    | { readonly boolValue: boolean };
}

interface OtlpSpanJson {
  readonly traceId: string;
  readonly spanId: string;
  readonly parentSpanId?: string;
  readonly name: string;
  readonly kind: 1;
  readonly startTimeUnixNano: string;
  readonly endTimeUnixNano: string;
  readonly attributes: OtlpKeyValue[];
  readonly status: { readonly code: 1 | 2 };
}

export interface OtlpExportPayload {
  readonly resourceSpans: Array<{
    readonly resource: { readonly attributes: OtlpKeyValue[] };
    readonly scopeSpans: Array<{
      readonly scope: { readonly name: string; readonly version: string };
      readonly spans: OtlpSpanJson[];
    }>;
  }>;
}

export function parseSampleRate(raw: string | undefined, fallback = DEFAULT_SAMPLE_RATE): number {
  if (raw === undefined || raw.trim() === '') return fallback;
  const parsed = Number(raw.trim());
  return Number.isFinite(parsed) ? Math.max(0, Math.min(1, parsed)) : fallback;
}

export function evaluateSampling(
  span: VoiceSpan,
  config: SamplingConfig
): { readonly sampled: boolean; readonly reason: VoiceSpanSampledReason } {
  if (span.status !== 'ok') return { sampled: true, reason: 'error' };
  if (span.durationMs > config.slowTurnThresholdMs) return { sampled: true, reason: 'slow_turn' };
  if (span.attributes.isCanary === true) return { sampled: true, reason: 'canary' };
  const rate = Math.max(0, Math.min(1, config.baselineRate));
  if (rate <= 0) return { sampled: false, reason: 'none' };
  const parsed = Number.parseInt(span.traceId.slice(0, 8), 16);
  const ratio = Number.isFinite(parsed) && parsed >= 0 ? parsed / UINT32_SPACE : 1;
  return rate >= 1 || ratio < rate
    ? { sampled: true, reason: 'baseline' }
    : { sampled: false, reason: 'none' };
}

function toOtlpAttribute(key: string, value: string | number | boolean): OtlpKeyValue {
  if (typeof value === 'boolean') return { key, value: { boolValue: value } };
  if (typeof value === 'number') {
    return Number.isInteger(value)
      ? { key, value: { intValue: String(value) } }
      : { key, value: { doubleValue: value } };
  }
  return { key, value: { stringValue: value } };
}

export function serializeOtlpTracePayload(
  items: readonly QueuedSpan[],
  serviceName = 'ferni-voice-agent',
  gcpProjectId?: string
): OtlpExportPayload {
  const toNano = (ms: number): string => {
    const safeMs = Number.isFinite(ms) && ms > 0 ? Math.trunc(ms) : 0;
    return (BigInt(safeMs) * 1_000_000n).toString();
  };
  const spans: OtlpSpanJson[] = items.map(({ span, sampledReason }) => ({
    traceId: span.traceId,
    spanId: span.spanId,
    ...(span.parentSpanId !== undefined ? { parentSpanId: span.parentSpanId } : {}),
    name: span.kind,
    kind: 1,
    startTimeUnixNano: toNano(span.startTimeMs),
    endTimeUnixNano: toNano(span.endTimeMs),
    attributes: [
      ...Object.entries(span.attributes)
        .filter((e): e is [string, string | number | boolean] => e[1] !== undefined)
        .map(([k, v]) => toOtlpAttribute(k, v)),
      toOtlpAttribute('sampledReason', sampledReason),
    ],
    status: { code: span.status === 'ok' ? 1 : 2 },
  }));
  const resourceAttrs: OtlpKeyValue[] = [
    { key: 'service.name', value: { stringValue: serviceName } },
  ];
  if (gcpProjectId !== undefined && gcpProjectId.trim().length > 0) {
    resourceAttrs.push({ key: 'gcp.project_id', value: { stringValue: gcpProjectId.trim() } });
  }
  return {
    resourceSpans: [
      {
        resource: { attributes: resourceAttrs },
        scopeSpans: [{ scope: { name: 'ferni.observability.tracing', version: '1.0.0' }, spans }],
      },
    ],
  };
}
