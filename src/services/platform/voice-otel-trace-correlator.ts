/**
 * OpenTelemetry End-to-End Voice Turn Trace Correlator & Latency Attribution Engine.
 *
 * Pure, deterministic W3C `traceparent` parser and distributed span correlator
 * across Browser WebRTC → Cloud Run → LiveKit → STT → LLM → Tool → TTS:
 * - Validates W3C traceparent headers (`00-<32-hex>-<16-hex>-<2-hex>`).
 * - Computes wall-clock glass-to-glass latency without double-counting overlapping spans.
 * - Identifies critical-path bottleneck stage, missing pipeline stages, broken parent links,
 *   and SLO budget breaches.
 */

export type VoicePipelineStage =
  'webrtc_ingress' | 'cloud_run' | 'livekit' | 'stt' | 'llm_ttft' | 'tool_exec' | 'tts_ttfa';

export interface VoiceTraceSpan {
  readonly spanId: string;
  readonly parentSpanId: string | null;
  readonly traceId: string;
  readonly stage: VoicePipelineStage;
  readonly startMs: number;
  readonly endMs: number;
  readonly status: 'ok' | 'error';
}

interface ParsedTraceparent {
  readonly version: string;
  readonly traceId: string;
  readonly parentSpanId: string;
  readonly sampled: boolean;
}

export interface VoiceTraceSloPolicy {
  readonly targetGlassToGlassMs: number;
  readonly stageBudgetsMs: Readonly<Partial<Record<VoicePipelineStage, number>>>;
}

interface StageAttribution {
  readonly stage: VoicePipelineStage;
  readonly durationMs: number;
  readonly shareOfTotal: number;
  readonly budgetMs: number | null;
  readonly breachedBudget: boolean;
}

export interface VoiceTraceCorrelationReport {
  readonly traceId: string | null;
  readonly traceparentValid: boolean;
  readonly glassToGlassMs: number;
  readonly sumStageDurationMs: number;
  readonly parallelOverlapSavedMs: number;
  readonly sloMet: boolean;
  readonly bottleneckStage: VoicePipelineStage | null;
  readonly missingRequiredStages: readonly VoicePipelineStage[];
  readonly orphanSpanIds: readonly string[];
  readonly errorStages: readonly VoicePipelineStage[];
  readonly attributions: readonly StageAttribution[];
}

const REQUIRED_STAGES: readonly VoicePipelineStage[] = [
  'webrtc_ingress',
  'livekit',
  'stt',
  'llm_ttft',
  'tts_ttfa',
];

const TRACEPARENT_RE = /^([0-9a-f]{2})-([0-9a-f]{32})-([0-9a-f]{16})-([0-9a-f]{2})$/;
const ZERO_TRACE = '00000000000000000000000000000000';
const ZERO_SPAN = '0000000000000000';

function round4(value: number): number {
  return Math.round(value * 10000) / 10000;
}

/**
 * Parses and validates a W3C `traceparent` header.
 */
export function parseW3CTraceparent(header: string | null | undefined): ParsedTraceparent | null {
  if (header === null || header === undefined) return null;
  const match = TRACEPARENT_RE.exec(header.trim().toLowerCase());
  if (match === null) return null;
  const [, version, traceId, parentSpanId, flags] = match;
  if (
    version === undefined ||
    traceId === undefined ||
    parentSpanId === undefined ||
    flags === undefined
  ) {
    return null;
  }
  if (version === 'ff' || traceId === ZERO_TRACE || parentSpanId === ZERO_SPAN) return null;
  const sampled = (Number.parseInt(flags, 16) & 0x01) === 1;
  return { version, traceId, parentSpanId, sampled };
}

function buildStageAttributions(
  spans: readonly VoiceTraceSpan[],
  glassToGlassMs: number,
  policy: VoiceTraceSloPolicy
): { attributions: StageAttribution[]; sumDurationMs: number } {
  const byStage = new Map<VoicePipelineStage, number>();
  for (const span of spans) {
    const dur = Math.max(0, span.endMs - span.startMs);
    byStage.set(span.stage, (byStage.get(span.stage) ?? 0) + dur);
  }

  let sumDurationMs = 0;
  const attributions: StageAttribution[] = [];
  for (const [stage, durationMs] of byStage.entries()) {
    sumDurationMs += durationMs;
    const budget = policy.stageBudgetsMs[stage] ?? null;
    attributions.push({
      stage,
      durationMs: Math.round(durationMs),
      shareOfTotal: glassToGlassMs > 0 ? round4(durationMs / glassToGlassMs) : 0,
      budgetMs: budget,
      breachedBudget: budget !== null && durationMs > budget,
    });
  }
  attributions.sort((a, b) => b.durationMs - a.durationMs || a.stage.localeCompare(b.stage));
  return { attributions, sumDurationMs: Math.round(sumDurationMs) };
}

function findOrphanSpans(spans: readonly VoiceTraceSpan[]): string[] {
  const ids = new Set(spans.map((s) => s.spanId));
  const orphans: string[] = [];
  for (const span of spans) {
    if (span.parentSpanId !== null && !ids.has(span.parentSpanId)) {
      orphans.push(span.spanId);
    }
  }
  return orphans.sort();
}

/**
 * Correlates distributed voice-turn spans under a single W3C trace, computing
 * wall-clock glass-to-glass latency, overlap savings, bottleneck attribution,
 * missing stages, and SLO verdict.
 */
export function correlateVoiceTurnTrace(
  traceparent: string | null | undefined,
  spans: readonly VoiceTraceSpan[],
  policy: VoiceTraceSloPolicy
): VoiceTraceCorrelationReport {
  const parsed = parseW3CTraceparent(traceparent);
  const traceId = parsed?.traceId ?? spans[0]?.traceId ?? null;
  const matching =
    traceId !== null ? spans.filter((s) => s.traceId.toLowerCase() === traceId.toLowerCase()) : [];

  if (matching.length === 0) {
    return {
      traceId,
      traceparentValid: parsed !== null,
      glassToGlassMs: 0,
      sumStageDurationMs: 0,
      parallelOverlapSavedMs: 0,
      sloMet: false,
      bottleneckStage: null,
      missingRequiredStages: [...REQUIRED_STAGES],
      orphanSpanIds: [],
      errorStages: [],
      attributions: [],
    };
  }

  const minStart = Math.min(...matching.map((s) => s.startMs));
  const maxEnd = Math.max(...matching.map((s) => s.endMs));
  const glassToGlassMs = Math.max(0, Math.round(maxEnd - minStart));

  const { attributions, sumDurationMs } = buildStageAttributions(matching, glassToGlassMs, policy);
  const presentStages = new Set(matching.map((s) => s.stage));
  const missingRequiredStages = REQUIRED_STAGES.filter((s) => !presentStages.has(s));
  const errorStages = Array.from(
    new Set(matching.filter((s) => s.status === 'error').map((s) => s.stage))
  ).sort();
  const orphanSpanIds = findOrphanSpans(matching);
  const anyBudgetBreach = attributions.some((a) => a.breachedBudget);

  return {
    traceId,
    traceparentValid: parsed !== null,
    glassToGlassMs,
    sumStageDurationMs: sumDurationMs,
    parallelOverlapSavedMs: Math.max(0, sumDurationMs - glassToGlassMs),
    sloMet:
      glassToGlassMs <= policy.targetGlassToGlassMs && !anyBudgetBreach && errorStages.length === 0,
    bottleneckStage: attributions[0]?.stage ?? null,
    missingRequiredStages,
    orphanSpanIds,
    errorStages,
    attributions,
  };
}
