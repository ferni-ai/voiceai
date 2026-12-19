/**
 * W3C traceparent outbound HTTP header helpers and turn stage duration resolution.
 * Behind VOICE_DISTRIBUTED_TRACING=off with byte-identical flag-off parity.
 */
import { getActiveTraceparent, isVoiceTracingEnabled } from './voice-trace-context.js';

import type { Env } from '../../config/env-flag.js';
import type { VoiceSpanStatus, VoiceSpanToolAutonomyTier } from './span-attributes.js';
import type { VoiceSpanKind } from './voice-span-recorder.js';

export interface RustStageTimingDelta {
  readonly preSttUs: number;
  readonly postTtsUs: number;
  readonly tempoUs: number;
  readonly frameCount: number;
  readonly maxUs: number;
}

export type RustStageTimingReader = (
  sessionId?: string,
  reset?: boolean
) => RustStageTimingDelta | null;

export interface TurnSpanDurations {
  readonly rustDspPreSttMs?: number | null;
  readonly vadEotMs?: number | null;
  readonly sttFinalMs?: number | null;
  readonly llmTtftMs?: number | null;
  readonly ttsTtfbMs?: number | null;
  readonly rustDspPostTtsMs?: number | null;
  readonly livekitWirePushMs?: number | null;
}

export interface TurnSpanStitchInput {
  readonly sessionId: string;
  readonly turnSeq: number;
  readonly durations: TurnSpanDurations;
  readonly callTraceId?: string;
  readonly parentSpanId?: string;
  readonly persona?: string | null;
  readonly platform?: string | null;
  readonly model?: string | null;
  readonly tokenCount?: number | null;
  readonly cachedTokenCount?: number | null;
  readonly isPreemptive?: boolean;
  readonly isInterrupted?: boolean;
  readonly rustTiming?: RustStageTimingDelta | null;
  readonly env?: Env;
}

export interface CallLaunchSpanInput {
  readonly jobId: string;
  readonly sessionId?: string;
  readonly platform?: string;
  readonly jobToFirstAudioMs?: number;
  readonly ttfwMs?: number;
  readonly env?: Env;
}

export interface ToolSpanInput {
  readonly sessionId: string;
  readonly durationMs: number;
  readonly status?: VoiceSpanStatus;
  readonly persona?: string | null;
  readonly toolAutonomyTier?: VoiceSpanToolAutonomyTier;
  readonly fromCache?: boolean;
  readonly isSpeculative?: boolean;
  readonly env?: Env;
}

export const clampNonNegativeMs = (v: number | null | undefined): number | undefined =>
  v === null || v === undefined || !Number.isFinite(v) ? undefined : v < 0 ? 0 : v;

/** Computes bounded [0, 1] KV-cache hit ratio when prompt and cached token counts are valid. */
function computeKvCacheHitRatio(
  tokenCount?: number | null,
  cachedTokenCount?: number | null
): number | undefined {
  if (
    tokenCount == null ||
    cachedTokenCount == null ||
    !Number.isFinite(tokenCount) ||
    !Number.isFinite(cachedTokenCount) ||
    tokenCount <= 0 ||
    cachedTokenCount < 0
  ) {
    return undefined;
  }
  return Number(Math.min(1, cachedTokenCount / tokenCount).toFixed(4));
}

const usToMs = (us: number): number => (Number.isFinite(us) && us > 0 ? us / 1000 : 0);

/** Ordered per-turn server pipeline stages with monotonic non-negative durations. */
export function resolveTurnStages(
  durations: TurnSpanDurations,
  rust: RustStageTimingDelta | null
): Array<[VoiceSpanKind, number | undefined]> {
  return [
    [
      'rust_dsp_pre_stt',
      clampNonNegativeMs(durations.rustDspPreSttMs) ?? (rust ? usToMs(rust.preSttUs) : undefined),
    ],
    ['vad_eot', clampNonNegativeMs(durations.vadEotMs)],
    ['stt_final', clampNonNegativeMs(durations.sttFinalMs)],
    ['llm_ttft', clampNonNegativeMs(durations.llmTtftMs)],
    ['tts_ttfb', clampNonNegativeMs(durations.ttsTtfbMs)],
    [
      'rust_dsp_post_tts',
      clampNonNegativeMs(durations.rustDspPostTtsMs) ??
        (rust ? usToMs(rust.postTtsUs + rust.tempoUs) : undefined),
    ],
    ['livekit_wire_push', clampNonNegativeMs(durations.livekitWirePushMs)],
  ];
}

export function buildTurnStageAttributes(
  kind: VoiceSpanKind,
  durationMs: number,
  input: TurnSpanStitchInput,
  rust: RustStageTimingDelta | null
): Record<string, string | number | boolean | undefined> {
  const isLlm = kind === 'llm_ttft';
  const isDsp = kind === 'rust_dsp_pre_stt' || kind === 'rust_dsp_post_tts';
  return {
    turnSeq: input.turnSeq,
    durationMs,
    persona: input.persona ?? undefined,
    platform: input.platform ?? undefined,
    model: isLlm ? (input.model ?? undefined) : undefined,
    tokenCount: isLlm ? (input.tokenCount ?? undefined) : undefined,
    cachedTokenCount: isLlm ? (input.cachedTokenCount ?? undefined) : undefined,
    kvCacheHitRatio: isLlm
      ? computeKvCacheHitRatio(input.tokenCount, input.cachedTokenCount)
      : undefined,
    audioFrameCount: isDsp && rust ? rust.frameCount : undefined,
    isPreemptive: input.isPreemptive,
    isInterrupted: input.isInterrupted,
  };
}

export function buildToolSpanAttributes(
  input: ToolSpanInput,
  durationMs: number
): Record<string, string | number | boolean | undefined> {
  return {
    durationMs,
    persona: input.persona ?? undefined,
    toolAutonomyTier: input.toolAutonomyTier,
    fromCache: input.fromCache,
    isSpeculative: input.isSpeculative,
  };
}

export function buildOutboundTraceHeaders(
  existing?: Readonly<Record<string, string>>,
  env: Env = process.env
): Record<string, string> | undefined {
  const traceparent = isVoiceTracingEnabled(env) ? getActiveTraceparent(env) : undefined;
  return traceparent ? { ...existing, traceparent } : existing ? { ...existing } : undefined;
}

export function withTraceparentHttpOptions<
  T extends { baseUrl: string; headers?: Record<string, string> },
>(httpOptions: T, env: Env = process.env): T & { readonly headers?: Record<string, string> } {
  const traceparent = isVoiceTracingEnabled(env) ? getActiveTraceparent(env) : undefined;
  return traceparent
    ? { ...httpOptions, headers: { ...httpOptions.headers, traceparent } }
    : httpOptions;
}
