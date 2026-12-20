/**
 * OpenTelemetry End-to-End Voice Trace Verifier
 *
 * Pure deterministic static/runtime auditor for distributed voice-turn traces
 * spanning `browser.webrtc -> cloudrun.api -> livekit.room -> stt -> llm ->
 * (tool) -> tts`. Detects:
 *  - Missing required pipeline hops or broken W3C `traceId` / `parentSpanId`
 *    propagation across container/process boundaries
 *  - Disabled tracing or zeroed sampling (`SENTRY_TRACES_SAMPLE_RATE=0`,
 *    `otelExporterEnabled=false`)
 *  - High unattributed latency gaps between consecutive spans
 *
 * @module observability/otel-e2e-trace-auditor
 */

type TraceVerdict = 'healthy' | 'degraded' | 'broken_trace';
type TraceStage =
  'browser.webrtc' | 'cloudrun.api' | 'livekit.room' | 'stt' | 'llm' | 'tool' | 'tts';

export interface VoiceTraceSpan {
  spanId: string;
  parentSpanId?: string;
  traceId: string;
  stage: TraceStage;
  startMs: number;
  endMs: number;
  status?: 'ok' | 'error';
}

export interface TraceTelemetryConfig {
  otelExporterEnabled: boolean;
  traceSampleRate: number;
  sentryTracesSampleRate: number;
}

export interface VoiceTraceAuditInput {
  spans: VoiceTraceSpan[];
  config: TraceTelemetryConfig;
  toolInvoked?: boolean;
  maxGapRatioPct?: number;
  glassToGlassBudgetMs?: number;
}

interface TraceFinding {
  code:
    | 'OTEL_EXPORTER_DISABLED'
    | 'ZERO_TRACE_SAMPLE_RATE'
    | 'MISSING_REQUIRED_STAGE'
    | 'TRACE_ID_MISMATCH'
    | 'BROKEN_PARENT_LINK'
    | 'UNATTRIBUTED_LATENCY_GAP'
    | 'BUDGET_EXCEEDED';
  severity: 'critical' | 'warning';
  message: string;
}

interface VoiceTraceAuditReport {
  verdict: TraceVerdict;
  traceCompletenessPct: number;
  glassToGlassMs: number;
  attributedSpanMs: number;
  unattributedGapMs: number;
  gapRatioPct: number;
  stageDurationsMs: Record<string, number>;
  findings: TraceFinding[];
}

const BASE_REQUIRED_STAGES: TraceStage[] = [
  'browser.webrtc',
  'cloudrun.api',
  'livekit.room',
  'stt',
  'llm',
  'tts',
];

const DEFAULT_MAX_GAP_RATIO_PCT = 25;
const DEFAULT_GLASS_BUDGET_MS = 1200;

function checkTelemetryConfig(config: TraceTelemetryConfig): TraceFinding[] {
  const findings: TraceFinding[] = [];
  if (!config.otelExporterEnabled) {
    findings.push({
      code: 'OTEL_EXPORTER_DISABLED',
      severity: 'critical',
      message: 'OpenTelemetry exporter is disabled; distributed voice spans are not emitted',
    });
  }
  if (config.traceSampleRate <= 0 || config.sentryTracesSampleRate <= 0) {
    findings.push({
      code: 'ZERO_TRACE_SAMPLE_RATE',
      severity: 'warning',
      message: `Tracing sample rate is zero (otel=${config.traceSampleRate}, sentry=${config.sentryTracesSampleRate})`,
    });
  }
  return findings;
}

function checkStageAndParentIntegrity(
  spans: VoiceTraceSpan[],
  requiredStages: TraceStage[]
): { findings: TraceFinding[]; missingCount: number } {
  const findings: TraceFinding[] = [];
  const presentStages = new Set(spans.map((s) => s.stage));
  let missingCount = 0;

  for (const stage of requiredStages) {
    if (!presentStages.has(stage)) {
      missingCount += 1;
      findings.push({
        code: 'MISSING_REQUIRED_STAGE',
        severity: 'critical',
        message: `Missing required distributed trace hop "${stage}"`,
      });
    }
  }

  const traceIds = new Set(spans.map((s) => s.traceId));
  if (traceIds.size > 1) {
    findings.push({
      code: 'TRACE_ID_MISMATCH',
      severity: 'critical',
      message: `Spans split across ${traceIds.size} traceIds; W3C traceparent context was dropped`,
    });
  }

  const spanIds = new Set(spans.map((s) => s.spanId));
  for (const span of spans) {
    if (span.parentSpanId !== undefined && !spanIds.has(span.parentSpanId)) {
      findings.push({
        code: 'BROKEN_PARENT_LINK',
        severity: 'critical',
        message: `Span "${span.spanId}" (${span.stage}) references unknown parentSpanId "${span.parentSpanId}"`,
      });
    }
  }

  return { findings, missingCount };
}

function computeSpanTiming(spans: VoiceTraceSpan[]): {
  glassToGlassMs: number;
  attributedSpanMs: number;
  unattributedGapMs: number;
  gapRatioPct: number;
  stageDurationsMs: Record<string, number>;
} {
  if (spans.length === 0) {
    return {
      glassToGlassMs: 0,
      attributedSpanMs: 0,
      unattributedGapMs: 0,
      gapRatioPct: 0,
      stageDurationsMs: {},
    };
  }

  const sorted = [...spans].sort((a, b) => a.startMs - b.startMs);
  const minStart = Math.min(...sorted.map((s) => s.startMs));
  const maxEnd = Math.max(...sorted.map((s) => s.endMs));
  const glassToGlassMs = Math.max(0, maxEnd - minStart);

  const stageDurationsMs: Record<string, number> = {};
  for (const s of sorted) {
    const dur = Math.max(0, s.endMs - s.startMs);
    stageDurationsMs[s.stage] = (stageDurationsMs[s.stage] ?? 0) + dur;
  }

  // Merge overlapping span intervals to measure true covered time vs unattributed gaps
  const merged: Array<[number, number]> = [];
  for (const s of sorted) {
    const start = s.startMs;
    const end = Math.max(s.startMs, s.endMs);
    const last = merged[merged.length - 1];
    if (last === undefined || start > last[1]) {
      merged.push([start, end]);
    } else if (end > last[1]) {
      last[1] = end;
    }
  }

  const attributedSpanMs = merged.reduce((sum, [a, b]) => sum + (b - a), 0);
  const unattributedGapMs = Math.max(0, glassToGlassMs - attributedSpanMs);
  const gapRatioPct =
    glassToGlassMs === 0 ? 0 : Math.round((unattributedGapMs / glassToGlassMs) * 10_000) / 100;

  return { glassToGlassMs, attributedSpanMs, unattributedGapMs, gapRatioPct, stageDurationsMs };
}

export function auditVoiceE2ETrace(input: VoiceTraceAuditInput): VoiceTraceAuditReport {
  const requiredStages: TraceStage[] = input.toolInvoked
    ? [...BASE_REQUIRED_STAGES, 'tool']
    : BASE_REQUIRED_STAGES;
  const maxGapRatioPct = input.maxGapRatioPct ?? DEFAULT_MAX_GAP_RATIO_PCT;
  const budgetMs = input.glassToGlassBudgetMs ?? DEFAULT_GLASS_BUDGET_MS;

  const findings: TraceFinding[] = [...checkTelemetryConfig(input.config)];
  const integrity = checkStageAndParentIntegrity(input.spans, requiredStages);
  findings.push(...integrity.findings);

  const timing = computeSpanTiming(input.spans);
  if (timing.glassToGlassMs > 0 && timing.gapRatioPct > maxGapRatioPct) {
    findings.push({
      code: 'UNATTRIBUTED_LATENCY_GAP',
      severity: 'warning',
      message: `Unattributed span gap is ${timing.gapRatioPct}% (${timing.unattributedGapMs}ms), exceeding ${maxGapRatioPct}% cap`,
    });
  }
  if (timing.glassToGlassMs > budgetMs) {
    findings.push({
      code: 'BUDGET_EXCEEDED',
      severity: 'warning',
      message: `Glass-to-glass latency ${timing.glassToGlassMs}ms exceeds ${budgetMs}ms budget`,
    });
  }

  const coveredStages = Math.max(0, requiredStages.length - integrity.missingCount);
  const traceCompletenessPct = Math.round((coveredStages / requiredStages.length) * 10_000) / 100;

  const hasCritical = findings.some((f) => f.severity === 'critical');
  const hasWarning = findings.some((f) => f.severity === 'warning');
  const verdict: TraceVerdict = hasCritical ? 'broken_trace' : hasWarning ? 'degraded' : 'healthy';

  return {
    verdict,
    traceCompletenessPct,
    glassToGlassMs: timing.glassToGlassMs,
    attributedSpanMs: timing.attributedSpanMs,
    unattributedGapMs: timing.unattributedGapMs,
    gapRatioPct: timing.gapRatioPct,
    stageDurationsMs: timing.stageDurationsMs,
    findings,
  };
}
