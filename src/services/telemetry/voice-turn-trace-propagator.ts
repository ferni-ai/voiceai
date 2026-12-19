/**
 * End-to-End OpenTelemetry Voice-Turn Distributed Trace Propagator.
 *
 * Implements W3C `traceparent` context parsing/formatting and zero-PII 7-stage
 * voice pipeline span correlation (`webrtc_ingress` -> `cloud_run_api` ->
 * `livekit_worker` -> `stt_final` -> `llm_ttft` -> `tool_dispatch` ->
 * `tts_first_audio`) with per-stage SLO budget attribution and bottleneck
 * classification.
 *
 * @module services/telemetry/voice-turn-trace-propagator
 */

export type VoiceTraceStage =
  | 'webrtc_ingress'
  | 'cloud_run_api'
  | 'livekit_worker'
  | 'stt_final'
  | 'llm_ttft'
  | 'tool_dispatch'
  | 'tts_first_audio';

interface W3CTraceContext {
  readonly version: '00';
  readonly traceId: string;
  readonly spanId: string;
  readonly traceFlags: string;
  readonly sampled: boolean;
}

export interface VoiceStageSpanInput {
  readonly stage: VoiceTraceStage;
  readonly durationMs: number;
  readonly status: 'ok' | 'error';
  readonly spanId?: string;
}

interface StageBudgetEvaluation {
  readonly stage: VoiceTraceStage;
  readonly durationMs: number;
  readonly budgetMs: number;
  readonly budgetRatio: number;
  readonly overBudget: boolean;
  readonly status: 'ok' | 'error';
}

interface VoiceTurnTraceAnalysis {
  readonly traceContext: W3CTraceContext;
  readonly outboundTraceparent: string;
  readonly totalG2gMs: number;
  readonly totalBudgetMs: number;
  readonly sloBreached: boolean;
  readonly bottleneckStage: VoiceTraceStage | null;
  readonly errorStages: readonly VoiceTraceStage[];
  readonly stages: readonly StageBudgetEvaluation[];
  readonly otelAttributes: Readonly<Record<string, string | number | boolean>>;
}

const STAGE_BUDGET_MS: Readonly<Record<VoiceTraceStage, number>> = {
  webrtc_ingress: 45,
  cloud_run_api: 35,
  livekit_worker: 40,
  stt_final: 130,
  llm_ttft: 220,
  tool_dispatch: 90,
  tts_first_audio: 90,
};

const TOTAL_G2G_BUDGET_MS = 650;
const TRACEPARENT_RE = /^00-([0-9a-f]{32})-([0-9a-f]{16})-([0-9a-f]{2})$/;
const ZERO_TRACE_ID = '00000000000000000000000000000000';
const ZERO_SPAN_ID = '0000000000000000';

function round3(v: number): number {
  return Math.round(v * 1000) / 1000;
}

function deterministicHex(seed: string, length: number): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  let out = '';
  let salt = 0;
  while (out.length < length) {
    const input = `${seed}:${salt++}`;
    for (let i = 0; i < input.length; i++) {
      const c = input.charCodeAt(i);
      h1 ^= c;
      h1 = Math.imul(h1, 16777619);
      h2 ^= c + salt;
      h2 = Math.imul(h2, 2246822519);
    }
    out += (h1 >>> 0).toString(16).padStart(8, '0') + (h2 >>> 0).toString(16).padStart(8, '0');
  }
  const sliced = out.slice(0, length);
  return /^0+$/.test(sliced) ? `${'1'.repeat(length)}` : sliced;
}

/** Parse and validate a W3C `traceparent` header, returning null on invalid input. */
export function parseTraceparent(header: string | undefined): W3CTraceContext | null {
  if (!header) return null;
  const match = TRACEPARENT_RE.exec(header.trim().toLowerCase());
  if (!match) return null;
  const [, traceId, spanId, traceFlags] = match;
  if (traceId === ZERO_TRACE_ID || spanId === ZERO_SPAN_ID) return null;
  const flagsNum = Number.parseInt(traceFlags, 16);
  return {
    version: '00',
    traceId,
    spanId,
    traceFlags,
    sampled: (flagsNum & 0x01) === 1,
  };
}

/** Format a W3C `traceparent` header from a trace context and optional child spanId. */
export function formatTraceparent(ctx: W3CTraceContext, childSpanId?: string): string {
  const spanId =
    childSpanId && /^[0-9a-f]{16}$/.test(childSpanId) && childSpanId !== ZERO_SPAN_ID
      ? childSpanId
      : ctx.spanId;
  return `${ctx.version}-${ctx.traceId}-${spanId}-${ctx.traceFlags}`;
}

/**
 * Correlate a 7-stage voice turn trace against per-stage SLO budgets,
 * propagate W3C trace context, and emit zero-PII OTel span attributes.
 */
export function analyzeVoiceTurnTrace(
  turnId: string,
  incomingTraceparent: string | undefined,
  spans: readonly VoiceStageSpanInput[]
): VoiceTurnTraceAnalysis {
  const parsed = parseTraceparent(incomingTraceparent);
  const traceContext: W3CTraceContext = parsed ?? {
    version: '00',
    traceId: deterministicHex(`trace:${turnId}`, 32),
    spanId: deterministicHex(`root:${turnId}`, 16),
    traceFlags: '01',
    sampled: true,
  };

  const childSpanId = deterministicHex(`child:${turnId}:${spans.length}`, 16);
  const outboundTraceparent = formatTraceparent(traceContext, childSpanId);

  const stages: StageBudgetEvaluation[] = [];
  const errorStages: VoiceTraceStage[] = [];
  let totalG2gMs = 0;
  let bottleneckStage: VoiceTraceStage | null = null;
  let maxBudgetRatio = -1;

  for (const span of spans) {
    const durationMs = Math.max(0, Number.isFinite(span.durationMs) ? round3(span.durationMs) : 0);
    const budgetMs = STAGE_BUDGET_MS[span.stage];
    const budgetRatio = round3(durationMs / budgetMs);
    const overBudget = durationMs > budgetMs;

    totalG2gMs += durationMs;
    if (span.status === 'error') errorStages.push(span.stage);
    if (budgetRatio > maxBudgetRatio) {
      maxBudgetRatio = budgetRatio;
      bottleneckStage = span.stage;
    }

    stages.push({
      stage: span.stage,
      durationMs,
      budgetMs,
      budgetRatio,
      overBudget,
      status: span.status,
    });
  }

  totalG2gMs = round3(totalG2gMs);
  const sloBreached = totalG2gMs > TOTAL_G2G_BUDGET_MS || errorStages.length > 0;

  const otelAttributes: Record<string, string | number | boolean> = {
    'ferni.trace.inherited': parsed !== null,
    'ferni.trace.stage_count': stages.length,
    'ferni.voice.g2g_ms': totalG2gMs,
    'ferni.voice.g2g_budget_ms': TOTAL_G2G_BUDGET_MS,
    'ferni.voice.slo_breached': sloBreached,
    'ferni.voice.error_stage_count': errorStages.length,
    ...(bottleneckStage ? { 'ferni.voice.bottleneck_stage': bottleneckStage } : {}),
  };

  return {
    traceContext,
    outboundTraceparent,
    totalG2gMs,
    totalBudgetMs: TOTAL_G2G_BUDGET_MS,
    sloBreached,
    bottleneckStage,
    errorStages,
    stages,
    otelAttributes,
  };
}
