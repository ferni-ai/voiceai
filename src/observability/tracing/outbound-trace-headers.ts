/**
 * W3C traceparent outbound HTTP header helpers and turn stage duration resolution.
 * Behind VOICE_DISTRIBUTED_TRACING=off with byte-identical flag-off parity.
 */
import { getActiveTraceparent, isVoiceTracingEnabled } from './voice-trace-context.js';

import type { Env } from '../../config/env-flag.js';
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
  readonly toolExecMs?: number | null;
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
  readonly cacheHitPct?: number | null;
  readonly toolCount?: number | null;
  readonly toolErrorCount?: number | null;
  readonly perceptualMos?: number | null;
  readonly rttMs?: number | null;
  readonly packetLossBps?: number | null;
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

export const clampNonNegativeMs = (v: number | null | undefined): number | undefined =>
  v === null || v === undefined || !Number.isFinite(v) ? undefined : v < 0 ? 0 : v;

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
    ['tool_exec', clampNonNegativeMs(durations.toolExecMs)],
    ['tts_ttfb', clampNonNegativeMs(durations.ttsTtfbMs)],
    [
      'rust_dsp_post_tts',
      clampNonNegativeMs(durations.rustDspPostTtsMs) ??
        (rust ? usToMs(rust.postTtsUs + rust.tempoUs) : undefined),
    ],
    ['livekit_wire_push', clampNonNegativeMs(durations.livekitWirePushMs)],
  ];
}

const opt = <T>(v: T | null | undefined): T | undefined => (v === null ? undefined : v);

function stageSpecificAttributes(
  kind: VoiceSpanKind,
  input: TurnSpanStitchInput,
  rust: RustStageTimingDelta | null
): Record<string, string | number | boolean | undefined> {
  if (kind === 'llm_ttft') {
    return {
      model: opt(input.model),
      tokenCount: opt(input.tokenCount),
      cachedTokenCount: opt(input.cachedTokenCount),
      cacheHitPct: opt(input.cacheHitPct),
    };
  }
  if (kind === 'tool_exec') {
    return { toolCount: opt(input.toolCount), toolErrorCount: opt(input.toolErrorCount) };
  }
  if (kind === 'livekit_wire_push' || kind === 'stt_final') {
    return {
      perceptualMos: opt(input.perceptualMos),
      rttMs: opt(input.rttMs),
      packetLossBps: opt(input.packetLossBps),
    };
  }
  if ((kind === 'rust_dsp_pre_stt' || kind === 'rust_dsp_post_tts') && rust) {
    return { audioFrameCount: rust.frameCount };
  }
  return {};
}

export function buildTurnStageAttributes(
  kind: VoiceSpanKind,
  durationMs: number,
  input: TurnSpanStitchInput,
  rust: RustStageTimingDelta | null
): Record<string, string | number | boolean | undefined> {
  return {
    turnSeq: input.turnSeq,
    durationMs,
    persona: input.persona ?? undefined,
    platform: input.platform ?? undefined,
    ...stageSpecificAttributes(kind, input, rust),
    isPreemptive: input.isPreemptive,
    isInterrupted: input.isInterrupted,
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
