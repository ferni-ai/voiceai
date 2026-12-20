/**
 * OpenTelemetry End-to-End Voice Trace Span Correlator.
 *
 * Pure, deterministic W3C `traceparent` span-tree validator and glass-to-glass
 * latency budget analyzer spanning:
 *   Browser WebRTC -> Cloud Run -> LiveKit -> STT -> LLM -> Tool -> TTS
 *
 * Detects broken parent links, clock skew, missing pipeline stages, and
 * bottlenecks breaching the sub-400ms frontier voice turn budget.
 *
 * @module services/platform/otel-voice-trace-correlator
 */

export type VoiceTraceStage = 'webrtc' | 'cloud-run' | 'livekit' | 'stt' | 'llm' | 'tool' | 'tts';

export interface VoiceTraceSpan {
  readonly spanId: string;
  readonly parentSpanId?: string | null;
  readonly traceId: string;
  readonly stage: VoiceTraceStage;
  readonly startMs: number;
  readonly endMs: number;
  readonly status: 'ok' | 'error';
}

export interface VoiceTraceCorrelationInput {
  readonly traceparent: string;
  readonly spans: readonly VoiceTraceSpan[];
  readonly glassToGlassBudgetMs?: number;
  readonly requiredStages?: readonly VoiceTraceStage[];
}

type TraceAnomalyCode =
  | 'INVALID_TRACEPARENT'
  | 'TRACE_ID_MISMATCH'
  | 'ORPHAN_SPAN'
  | 'CLOCK_SKEW_OR_NEGATIVE_DURATION'
  | 'MISSING_REQUIRED_STAGE'
  | 'SPAN_ERROR'
  | 'GLASS_TO_GLASS_BUDGET_BREACH';

interface TraceAnomaly {
  readonly code: TraceAnomalyCode;
  readonly severity: 'critical' | 'high' | 'medium';
  readonly spanId?: string;
  readonly message: string;
}

interface StageLatencyBreakdown {
  readonly stage: VoiceTraceStage;
  readonly durationMs: number;
  readonly sharePct: number;
}

interface VoiceTraceCorrelationReport {
  readonly verdict: 'healthy' | 'budget_breach' | 'broken_trace';
  readonly traceId: string | null;
  readonly spanCount: number;
  readonly glassToGlassMs: number;
  readonly budgetMs: number;
  readonly bottleneckStage: VoiceTraceStage | null;
  readonly missingStages: readonly VoiceTraceStage[];
  readonly stageBreakdown: readonly StageLatencyBreakdown[];
  readonly anomalies: readonly TraceAnomaly[];
}

const TRACEPARENT_RE = /^00-([0-9a-f]{32})-([0-9a-f]{16})-[0-9a-f]{2}$/;
const DEFAULT_BUDGET_MS = 400;
const DEFAULT_REQUIRED_STAGES: readonly VoiceTraceStage[] = ['webrtc', 'stt', 'llm', 'tts'];

function parseTraceparentId(traceparent: string): string | null {
  const m = TRACEPARENT_RE.exec(traceparent.trim());
  if (!m) return null;
  const traceId = m[1];
  if (traceId === '00000000000000000000000000000000') return null;
  return traceId;
}

function inspectSpans(
  spans: readonly VoiceTraceSpan[],
  expectedTraceId: string | null
): {
  anomalies: TraceAnomaly[];
  stageDurations: Map<VoiceTraceStage, number>;
  minStart: number;
  maxEnd: number;
} {
  const anomalies: TraceAnomaly[] = [];
  const spanIds = new Set(spans.map((s) => s.spanId));
  const stageDurations = new Map<VoiceTraceStage, number>();
  let minStart = Number.POSITIVE_INFINITY;
  let maxEnd = Number.NEGATIVE_INFINITY;

  for (const span of spans) {
    if (expectedTraceId && span.traceId !== expectedTraceId) {
      anomalies.push({
        code: 'TRACE_ID_MISMATCH',
        severity: 'critical',
        spanId: span.spanId,
        message: `Span ${span.spanId} carries traceId ${span.traceId}, expected ${expectedTraceId}.`,
      });
    }
    if (span.parentSpanId && !spanIds.has(span.parentSpanId)) {
      anomalies.push({
        code: 'ORPHAN_SPAN',
        severity: 'high',
        spanId: span.spanId,
        message: `Span ${span.spanId} (${span.stage}) references missing parentSpanId ${span.parentSpanId}.`,
      });
    }
    const dur = span.endMs - span.startMs;
    if (dur < 0) {
      anomalies.push({
        code: 'CLOCK_SKEW_OR_NEGATIVE_DURATION',
        severity: 'high',
        spanId: span.spanId,
        message: `Span ${span.spanId} (${span.stage}) has negative duration (${dur}ms).`,
      });
    } else {
      stageDurations.set(span.stage, (stageDurations.get(span.stage) ?? 0) + dur);
      if (span.startMs < minStart) minStart = span.startMs;
      if (span.endMs > maxEnd) maxEnd = span.endMs;
    }
    if (span.status === 'error') {
      anomalies.push({
        code: 'SPAN_ERROR',
        severity: 'high',
        spanId: span.spanId,
        message: `Span ${span.spanId} (${span.stage}) terminated with error status.`,
      });
    }
  }

  return { anomalies, stageDurations, minStart, maxEnd };
}

export function correlateVoiceTrace(
  input: VoiceTraceCorrelationInput
): VoiceTraceCorrelationReport {
  const budgetMs = input.glassToGlassBudgetMs ?? DEFAULT_BUDGET_MS;
  const required = input.requiredStages ?? DEFAULT_REQUIRED_STAGES;
  const traceId = parseTraceparentId(input.traceparent);
  const anomalies: TraceAnomaly[] = [];

  if (!traceId) {
    anomalies.push({
      code: 'INVALID_TRACEPARENT',
      severity: 'critical',
      message: `Invalid W3C traceparent header: "${input.traceparent}".`,
    });
  }

  const {
    anomalies: spanAnomalies,
    stageDurations,
    minStart,
    maxEnd,
  } = inspectSpans(input.spans, traceId);
  anomalies.push(...spanAnomalies);

  const missingStages = required.filter((stage) => !stageDurations.has(stage));
  for (const stage of missingStages) {
    anomalies.push({
      code: 'MISSING_REQUIRED_STAGE',
      severity: 'high',
      message: `End-to-end voice trace is missing required pipeline stage "${stage}".`,
    });
  }

  const glassToGlassMs =
    Number.isFinite(minStart) && Number.isFinite(maxEnd) ? Math.max(0, maxEnd - minStart) : 0;

  if (glassToGlassMs > budgetMs) {
    anomalies.push({
      code: 'GLASS_TO_GLASS_BUDGET_BREACH',
      severity: 'medium',
      message: `Glass-to-glass latency ${glassToGlassMs}ms exceeds ${budgetMs}ms frontier budget.`,
    });
  }

  const totalStageMs = Array.from(stageDurations.values()).reduce((sum, d) => sum + d, 0);
  const stageBreakdown: StageLatencyBreakdown[] = Array.from(stageDurations.entries())
    .map(([stage, durationMs]) => ({
      stage,
      durationMs,
      sharePct: totalStageMs > 0 ? Math.round((durationMs / totalStageMs) * 1000) / 10 : 0,
    }))
    .sort((a, b) => b.durationMs - a.durationMs);

  const hasBroken = anomalies.some((a) => a.severity === 'critical' || a.severity === 'high');
  let verdict: VoiceTraceCorrelationReport['verdict'] = 'healthy';
  if (hasBroken) {
    verdict = 'broken_trace';
  } else if (glassToGlassMs > budgetMs) {
    verdict = 'budget_breach';
  }

  return {
    verdict,
    traceId,
    spanCount: input.spans.length,
    glassToGlassMs,
    budgetMs,
    bottleneckStage: stageBreakdown[0]?.stage ?? null,
    missingStages,
    stageBreakdown,
    anomalies,
  };
}
