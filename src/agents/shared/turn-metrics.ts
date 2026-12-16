/**
 * Per-turn voice metrics.
 *
 * LiveKit emits one `metrics_collected` event per component per turn (end of
 * utterance, LLM, TTS, ...). This joins them into one record per turn, by
 * arrival order (see TurnMetricsAggregator), so latency and cost can be
 * measured per turn rather than guessed.
 *
 *   llmReadyMs        = when the reply's first tokens existed, from the end of the
 *                       caller's speech (never before the turn was committed)
 *   responseLatencyMs = llmReadyMs + TTS time-to-first-byte
 *
 * With preemptive generation the LLM starts before the turn is committed, so
 * LiveKit's EOU delay + TTFT counts the overlap twice (dev, 2026-10-05: 25 of
 * 25 replies were preemptive). The first token's wall-clock time is used
 * instead when the metrics carry it.
 *
 * loopLagP99Ms / loopLagMaxMs: how late this process's event loop ran from
 * the turn's commit to its LLM metric (the reply model's leg), so a slow first
 * reply can be told apart from busy turn-1 work on the same thread.
 *
 * The record carries no transcript or reply text.
 *
 * @module agents/shared/turn-metrics
 */
import { monitorEventLoopDelay } from 'node:perf_hooks';
import {
  onGatewayFirstAudio,
  type GatewayHolds,
} from '../../speech/tts-gateway/first-audio-observer.js';
import { markTTSFirstAudio } from './e2e-latency-tracker.js';

import { pipelineSpanStitcher } from '../../observability/tracing/pipeline-span-stitcher.js';
import { GlassToGlassCorrelator } from './glass-to-glass-correlator.js';

export interface EouMetric {
  type: 'eou_metrics';
  speechId?: string;
  endOfUtteranceDelayMs: number;
  transcriptionDelayMs: number;
  /** Epoch ms the caller stopped speaking; 0 when unknown. */
  lastSpeakingTimeMs?: number;
}

export interface LlmMetric {
  type: 'llm_metrics';
  speechId?: string;
  ttftMs: number;
  promptTokens: number;
  /** Prompt tokens the model served from its cache (Gemini cachedContentTokenCount). */
  promptCachedTokens?: number;
  completionTokens: number;
  /** Which model answered (LiveKit's MetricsMetadata). */
  metadata?: { modelName?: string };
  /** Epoch ms the request finished, and how long it ran. */
  timestamp?: number;
  durationMs?: number;
  /** The stream was closed before it finished (a dropped preemptive reply, a warm, a cut reply). */
  cancelled?: boolean;
  /** Gemini totalTokenCount: prompt + completion + thoughts. */
  totalTokens?: number;
  /** Hidden reasoning tokens, when the plugin breaks them out (0 otherwise). */
  reasoningTokens?: number;
}

interface TtsMetric {
  type: 'tts_metrics';
  speechId?: string;
  ttfbMs: number;
  charactersCount: number;
  cancelled: boolean;
}

interface GatewayFirstAudioMetric {
  type: 'gateway_first_audio';
  ttfbMs: number;
  pushMs?: number;
  holds?: GatewayHolds;
  firstAudioAtMs?: number;
}

type AnyMetric =
  EouMetric | LlmMetric | TtsMetric | GatewayFirstAudioMetric | { type: string; speechId?: string };

export interface TurnMetricsRecord {
  speechId: string;
  /** llmReadyMs + TTS TTFB (or exact wall-clock firstAudioAtMs - lastSpeakingTimeMs); null when TTS reported no metrics. */
  responseLatencyMs: number | null;
  /** From the end of the caller's speech to the reply's first tokens (see module doc). */
  llmReadyMs: number;
  eouDelayMs: number;
  transcriptionDelayMs: number;
  llmTtftMs: number;
  ttsTtfbMs: number | null;
  /** Epoch ms when the Cartesia gateway emitted the first audio frame; null when not observed. */
  ttsFirstAudioAtMs: number | null;
  promptTokens: number;
  /** Of promptTokens, how many came from the model's prompt cache. */
  promptCachedTokens: number;
  completionTokens: number;
  ttsCharacters: number;
  /** The TTS for this reply was cancelled, i.e. the user interrupted it. */
  interrupted: boolean;
  /** Event-loop delay from the commit to the LLM metric; null when not measured. */
  loopLagP99Ms: number | null;
  loopLagMaxMs: number | null;
}

export interface LoopLag {
  p99Ms: number;
  maxMs: number;
}

/** Starts measuring; the returned function stops and reads (null: no samples). */
export type LoopLagMeter = () => () => LoopLag | null;

const LAG_RESOLUTION_MS = 10;

/** perf_hooks' event-loop delay histogram over one window, minus its timer period. */
export const measureLoopLag: LoopLagMeter = () => {
  const h = monitorEventLoopDelay({ resolution: LAG_RESOLUTION_MS });
  h.enable();
  return () => {
    h.disable();
    if (h.count === 0) return null;
    const late = (ns: number): number => Math.max(0, Math.round(ns / 1e6 - LAG_RESOLUTION_MS));
    return { p99Ms: late(h.percentile(99)), maxMs: late(h.max) };
  };
};

interface OpenTurn {
  eou: EouMetric;
  llm?: LlmMetric;
  gateway?: GatewayFirstAudioMetric;
  lag?: LoopLag | null;
}

/**
 * Joins metrics into turns by ARRIVAL ORDER, not speechId: in LiveKit 1.5.1
 * only eou_metrics carries a speechId; llm_metrics and tts_metrics carry just
 * a requestId. An end-of-utterance opens a turn; its first LLM metric and the
 * first TTS metric (or Cartesia gateway first-audio frame) complete it. TTS
 * with no open turn (e.g. the greeting) is ignored, later LLM calls in the
 * same turn (tool calls) are ignored, and a new end-of-utterance abandons an
 * unanswered turn.
 *
 * When a turn has an LLM metric and no TTS or gateway first-audio signal ever
 * arrives, it is emitted without TTS figures when the next end-of-utterance
 * arrives.
 */
export class TurnMetricsAggregator {
  private open: OpenTurn | null = null;
  private stopLag: (() => LoopLag | null) | undefined;

  constructor(private readonly meter: LoopLagMeter = measureLoopLag) {}

  /** Record a Cartesia gateway first-audio frame for the active turn. */
  addGatewayFirstAudio(sample: Omit<GatewayFirstAudioMetric, 'type'>): TurnMetricsRecord | null {
    return this.add({ type: 'gateway_first_audio', ...sample });
  }

  /** Add one metric. Returns the completed record once a turn has eou, llm and tts (or gateway first audio). */
  add(metric: AnyMetric): TurnMetricsRecord | null {
    if (metric.type === 'eou_metrics') {
      const open = this.open;
      const unfinished = open?.llm
        ? toRecord(open.eou, open.llm, undefined, open.lag, open.gateway)
        : null;
      this.stopLag?.();
      this.stopLag = this.meter();
      this.open = { eou: metric as EouMetric };
      return unfinished;
    }
    const turn = this.open;
    if (!turn) return null;
    if (metric.type === 'llm_metrics') {
      if (!turn.llm) {
        turn.llm = metric as LlmMetric;
        turn.lag = this.stopLag?.() ?? null;
        this.stopLag = undefined;
        // Streaming overlap: Cartesia gateway may emit first audio before the LLM stream finishes.
        if (turn.gateway) {
          this.open = null;
          return toRecord(turn.eou, turn.llm, undefined, turn.lag, turn.gateway);
        }
      }
      return null;
    }
    if (metric.type === 'gateway_first_audio') {
      if (!turn.gateway) turn.gateway = metric as GatewayFirstAudioMetric;
      if (!turn.llm) return null;
      this.open = null;
      return toRecord(turn.eou, turn.llm, undefined, turn.lag, turn.gateway);
    }
    if (metric.type !== 'tts_metrics' || !turn.llm) return null;
    this.open = null;
    return toRecord(turn.eou, turn.llm, metric as TtsMetric, turn.lag);
  }
}

/** When the first tokens existed, from the end of the caller's speech; never before the commit. */
export function llmReady(eou: EouMetric, llm: LlmMetric): number {
  const stoppedAt = eou.lastSpeakingTimeMs ?? 0;
  if (stoppedAt > 0 && llm.timestamp && llm.durationMs !== undefined && llm.ttftMs >= 0) {
    const firstTokenAt = llm.timestamp - llm.durationMs + llm.ttftMs;
    return Math.max(eou.endOfUtteranceDelayMs, firstTokenAt - stoppedAt);
  }
  return eou.endOfUtteranceDelayMs + llm.ttftMs;
}

function gatewayTtfb(gateway: GatewayFirstAudioMetric): number {
  if (gateway.pushMs !== undefined) {
    return Math.max(0, Math.round(gateway.ttfbMs - gateway.pushMs));
  }
  return Math.max(0, Math.round(gateway.ttfbMs));
}

function gatewayResponseLatency(
  eou: EouMetric,
  llmReadyMs: number,
  ttsTtfbMs: number,
  gateway: GatewayFirstAudioMetric
): number {
  const stoppedAt = eou.lastSpeakingTimeMs ?? 0;
  if (
    stoppedAt > 0 &&
    gateway.firstAudioAtMs !== undefined &&
    Number.isFinite(gateway.firstAudioAtMs) &&
    gateway.firstAudioAtMs >= stoppedAt
  ) {
    return Math.max(llmReadyMs, Math.round(gateway.firstAudioAtMs - stoppedAt));
  }
  return llmReadyMs + ttsTtfbMs;
}

function toRecord(
  eou: EouMetric,
  llm: LlmMetric,
  tts?: TtsMetric,
  lag?: LoopLag | null,
  gateway?: GatewayFirstAudioMetric
): TurnMetricsRecord {
  const llmReadyMs = llmReady(eou, llm);
  const ttsTtfbMs = tts ? tts.ttfbMs : gateway ? gatewayTtfb(gateway) : null;
  const responseLatencyMs = tts
    ? llmReadyMs + tts.ttfbMs
    : gateway && ttsTtfbMs !== null
      ? gatewayResponseLatency(eou, llmReadyMs, ttsTtfbMs, gateway)
      : null;
  return {
    speechId: eou.speechId ?? '',
    responseLatencyMs,
    llmReadyMs,
    eouDelayMs: eou.endOfUtteranceDelayMs,
    transcriptionDelayMs: eou.transcriptionDelayMs,
    llmTtftMs: llm.ttftMs,
    ttsTtfbMs,
    ttsFirstAudioAtMs: gateway?.firstAudioAtMs ?? null,
    promptTokens: llm.promptTokens,
    promptCachedTokens: llm.promptCachedTokens ?? 0,
    completionTokens: llm.completionTokens,
    ttsCharacters: tts ? tts.charactersCount : 0,
    interrupted: tts ? tts.cancelled : false,
    loopLagP99Ms: lag?.p99Ms ?? null,
    loopLagMaxMs: lag?.maxMs ?? null,
  };
}

interface EventSource {
  on: (event: string, handler: (ev: unknown) => void) => unknown;
  off: (event: string, handler: (ev: unknown) => void) => unknown;
}

/** LiveKit's voice.AgentSessionEventTypes.MetricsCollected. */
const METRICS_COLLECTED = 'metrics_collected';

export const TURN_METRICS_EVENT = METRICS_COLLECTED;

type GatewayAudioSink = (sample: Omit<GatewayFirstAudioMetric, 'type'>) => void;
const MAX_ACTIVE_SESSIONS = 1000;
const activeSessionSinks = new Map<string, Set<GatewayAudioSink>>();

onGatewayFirstAudio((sessionId, ttfbMs, pushMs, holds, firstAudioAtMs) => {
  markTTSFirstAudio(sessionId);
  const sinks = activeSessionSinks.get(sessionId);
  if (!sinks) return;
  const sample: Omit<GatewayFirstAudioMetric, 'type'> = {
    ttfbMs,
    pushMs,
    holds,
    firstAudioAtMs,
  };
  for (const sink of sinks) sink(sample);
});

function registerSessionSink(sessionId: string, sink: GatewayAudioSink): () => void {
  if (!sessionId) return () => undefined;
  let sinks = activeSessionSinks.get(sessionId);
  if (!sinks) {
    sinks = new Set<GatewayAudioSink>();
    activeSessionSinks.set(sessionId, sinks);
    while (activeSessionSinks.size > MAX_ACTIVE_SESSIONS) {
      const oldest = activeSessionSinks.keys().next().value;
      if (oldest === undefined) break;
      activeSessionSinks.delete(oldest);
    }
  }
  sinks.add(sink);
  return () => {
    const current = activeSessionSinks.get(sessionId);
    if (!current) return;
    current.delete(sink);
    if (current.size === 0) activeSessionSinks.delete(sessionId);
  };
}

export type TurnMetricsHandler = ((ev: unknown) => void) & {
  /** Unsubscribe this handler's gateway first-audio sink. */
  detach: () => void;
};

/** A `metrics_collected` handler with its own aggregator, wired to gateway first-audio events. */
export function createTurnMetricsHandler(
  sessionId: string,
  emit: (record: TurnMetricsRecord & { sessionId: string }) => void
): TurnMetricsHandler {
  const aggregator = new TurnMetricsAggregator();
  let turnSeq = 0;
  const emitRecord = (record: TurnMetricsRecord): void => {
    turnSeq += 1;
    const spans = pipelineSpanStitcher.stitchTurnSpans({
      sessionId,
      turnSeq,
      durations: {
        vadEotMs: record.eouDelayMs,
        sttFinalMs: record.transcriptionDelayMs,
        llmTtftMs: record.llmTtftMs,
        ttsTtfbMs: record.ttsTtfbMs,
      },
      tokenCount: record.promptTokens + record.completionTokens,
      cachedTokenCount: record.promptCachedTokens,
      isInterrupted: record.interrupted,
    });
    if (spans.length > 0) {
      GlassToGlassCorrelator.shared.recordServerTurnFromSpans(sessionId, turnSeq, spans);
    } else {
      GlassToGlassCorrelator.shared.recordServerTurn({
        sessionId,
        turnSeq,
        vadEotMs: record.eouDelayMs,
        sttMs: record.transcriptionDelayMs,
        llmTtftMs: record.llmTtftMs,
        ttsTtfbMs: record.ttsTtfbMs ?? undefined,
      });
    }
    emit({ sessionId, ...record });
  };
  const unregister = registerSessionSink(sessionId, (sample) => {
    const record = aggregator.addGatewayFirstAudio(sample);
    if (record) emitRecord(record);
  });
  const handler = (ev: unknown): void => {
    const metrics = (ev as { metrics?: AnyMetric } | undefined)?.metrics;
    if (!metrics) return;
    const record = aggregator.add(metrics);
    if (!record) return;
    emitRecord(record);
  };
  return Object.assign(handler, { detach: unregister });
}

/**
 * Subscribe a per-turn aggregator to a session's metrics events and Cartesia
 * gateway first-audio callbacks. `emit` gets one record per completed turn.
 * Returns a detach function.
 */
export function attachTurnMetrics(
  session: EventSource,
  sessionId: string,
  emit: (record: TurnMetricsRecord & { sessionId: string }) => void
): () => void {
  const handler = createTurnMetricsHandler(sessionId, emit);
  session.on(METRICS_COLLECTED, handler);
  return () => {
    handler.detach();
    session.off(METRICS_COLLECTED, handler);
  };
}
