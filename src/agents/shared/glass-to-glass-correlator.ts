/**
 * Bounded-map glass-to-glass latency correlator joining client `ferni.turn_trace`
 * relative monotonic offsets with server pipeline spans by (sessionId, turnSeq, traceId).
 * Computes p50/p95/p99 waterfall histograms and records client spans into VoiceSpanRecorder.
 * Strictly NO-OP when GLASS_TO_GLASS_TRACING=off. Zero PII.
 *
 * @module agents/shared/glass-to-glass-correlator
 */
import { performance } from 'node:perf_hooks';

import { flagOn, type Env } from '../../config/env-flag.js';
import { pipelineSpanStitcher } from '../../observability/tracing/pipeline-span-stitcher.js';
import type {
  VoiceSpan,
  VoiceSpanRecorder,
} from '../../observability/tracing/voice-span-recorder.js';
import { isValidSpanId, isValidTraceId } from '../../observability/tracing/voice-trace-context.js';
import { createLogger } from '../../utils/safe-logger.js';
import {
  registerTtfwRoom,
  unregisterTtfwRoom,
  type CallerBinding,
} from './time-to-first-word-caller.js';
import {
  buildTurnWaterfall,
  emptyWaterfallSamples,
  parseTurnClientTiming,
  summarizeWaterfallHistogram,
  TURN_TRACE_TOPIC,
  WATERFALL_STAGES,
  type CorrelatedTurnWaterfall,
  type ServerTurnTiming,
  type TurnClientTiming,
  type WaterfallHistogram,
} from './time-to-first-word-record.js';

const log = createLogger({ module: 'GlassToGlassCorrelator' });
const DEFAULT_GRACE_MS = 15_000;
const MAX_PENDING_TURNS = 512;
const MAX_HISTOGRAM_SAMPLES = 1024;
const MAX_JOB_BINDINGS = 256;

interface GlassToGlassOptions {
  readonly recorder?: VoiceSpanRecorder;
  readonly env?: Env;
  readonly nowMs?: () => number;
  readonly graceMs?: number;
  readonly maxPending?: number;
  readonly maxSamples?: number;
}

type DataListener = (
  payload: Uint8Array,
  participant?: unknown,
  kind?: unknown,
  topic?: string
) => void;

interface TurnTraceRoom {
  on: (event: 'dataReceived', listener: DataListener) => unknown;
  off: (event: 'dataReceived', listener: DataListener) => unknown;
}

interface PendingTurn {
  readonly sessionId: string;
  readonly turnSeq: number;
  readonly createdAtMs: number;
  server?: ServerTurnTiming;
  client?: TurnClientTiming;
}

function spansToServerTiming(
  sessionId: string,
  turnSeq: number,
  spans: readonly VoiceSpan[]
): ServerTurnTiming | null {
  if (spans.length === 0) return null;
  const [first] = spans;
  const byKind = new Map<string, number>();
  let platform: string | undefined;
  for (const s of spans) {
    if (!platform && s.attributes.platform) ({ platform } = s.attributes);
    byKind.set(s.kind, s.durationMs);
  }
  return {
    sessionId,
    turnSeq,
    traceId: first?.traceId,
    parentSpanId: first?.parentSpanId,
    platform,
    rustDspPreSttMs: byKind.get('rust_dsp_pre_stt'),
    vadEotMs: byKind.get('vad_eot'),
    sttMs: byKind.get('stt_final'),
    llmTtftMs: byKind.get('llm_ttft'),
    ttsTtfbMs: byKind.get('tts_ttfb'),
    rustDspPostTtsMs: byKind.get('rust_dsp_post_tts'),
    livekitWirePushMs: byKind.get('livekit_wire_push'),
  };
}

function evictOldest<K, V>(map: Map<K, V>, cap: number): void {
  if (map.size < cap) return;
  const oldest = map.keys().next().value;
  if (oldest !== undefined) map.delete(oldest);
}

export class GlassToGlassCorrelator {
  public static readonly shared = new GlassToGlassCorrelator();

  private readonly recorder: VoiceSpanRecorder;
  private readonly defaultEnv: Env | undefined;
  private readonly nowMs: () => number;
  private readonly graceMs: number;
  private readonly maxPending: number;
  private readonly maxSamples: number;
  private readonly pending = new Map<string, PendingTurn>();
  private readonly jobToSession = new Map<string, string>();
  private readonly samples = emptyWaterfallSamples();

  constructor(opts: GlassToGlassOptions = {}) {
    this.recorder = opts.recorder ?? pipelineSpanStitcher.getRecorder();
    this.defaultEnv = opts.env;
    this.nowMs = opts.nowMs ?? (() => performance.timeOrigin + performance.now());
    this.graceMs = opts.graceMs ?? DEFAULT_GRACE_MS;
    this.maxPending = opts.maxPending ?? MAX_PENDING_TURNS;
    this.maxSamples = opts.maxSamples ?? MAX_HISTOGRAM_SAMPLES;
  }

  public bindSession(jobId: string, sessionId: string, env?: Env): void {
    if (!this.isEnabled(env)) return;
    if (!this.jobToSession.has(jobId)) evictOldest(this.jobToSession, MAX_JOB_BINDINGS);
    this.jobToSession.set(jobId, sessionId);
  }

  public attachRoom(room: TurnTraceRoom, jobId: string, env?: Env): () => void {
    if (!this.isEnabled(env)) return () => undefined;
    const binding: CallerBinding = { bindCaller: (sid) => this.bindSession(jobId, sid, env) };
    const onData: DataListener = (payload, _p, _k, topic) => {
      if (topic !== TURN_TRACE_TOPIC) return;
      this.recordClientPayload(this.jobToSession.get(jobId) ?? jobId, payload, env);
    };
    registerTtfwRoom(room, binding);
    room.on('dataReceived', onData);
    return () => {
      unregisterTtfwRoom(room, binding);
      room.off('dataReceived', onData);
      this.endCall(jobId, env);
    };
  }

  public recordServerTurnFromSpans(
    sessionId: string,
    turnSeq: number,
    spans: readonly VoiceSpan[],
    env?: Env
  ): CorrelatedTurnWaterfall | null {
    if (!this.isEnabled(env)) return null;
    const timing = spansToServerTiming(sessionId, turnSeq, spans);
    return timing ? this.recordServerTurn(timing, env) : null;
  }

  public recordServerTurn(timing: ServerTurnTiming, env?: Env): CorrelatedTurnWaterfall | null {
    if (!this.isEnabled(env)) return null;
    const entry = this.getOrCreate(timing.sessionId, timing.turnSeq);
    entry.server = timing;
    return this.tryCorrelate(entry);
  }

  public recordClientPayload(
    sessionId: string,
    payload: Uint8Array,
    env?: Env
  ): CorrelatedTurnWaterfall | null {
    if (!this.isEnabled(env)) return null;
    const { timing, error } = parseTurnClientTiming(payload);
    if (!timing) {
      log.debug({ reason: error ?? 'invalid' }, 'Ignored turn trace payload');
      return null;
    }
    return this.recordClientTiming(sessionId, timing, env);
  }

  public recordClientTiming(
    sessionId: string,
    timing: TurnClientTiming,
    env?: Env
  ): CorrelatedTurnWaterfall | null {
    if (!this.isEnabled(env)) return null;
    const entry = this.getOrCreate(sessionId, timing.turnSeq);
    entry.client = timing;
    return this.tryCorrelate(entry);
  }

  public getWaterfallHistogram(): WaterfallHistogram {
    return summarizeWaterfallHistogram(this.samples);
  }

  public getPendingCount(): number {
    this.sweepExpired();
    return this.pending.size;
  }

  public endCall(jobId: string, env?: Env): void {
    if (!this.isEnabled(env)) return;
    const sid = this.jobToSession.get(jobId);
    this.jobToSession.delete(jobId);
    for (const [key, e] of this.pending) {
      if (e.sessionId === jobId || (sid !== undefined && e.sessionId === sid))
        this.pending.delete(key);
    }
  }

  private isEnabled(env?: Env): boolean {
    return flagOn('GLASS_TO_GLASS_TRACING', env ?? this.defaultEnv);
  }

  private getOrCreate(sessionId: string, turnSeq: number): PendingTurn {
    this.sweepExpired();
    const key = `${sessionId}:${turnSeq}`;
    const existing = this.pending.get(key);
    if (existing) return existing;
    evictOldest(this.pending, this.maxPending);
    const created: PendingTurn = { sessionId, turnSeq, createdAtMs: this.nowMs() };
    this.pending.set(key, created);
    return created;
  }

  private sweepExpired(): void {
    const cutoff = this.nowMs() - this.graceMs;
    for (const [key, entry] of this.pending)
      if (entry.createdAtMs < cutoff) this.pending.delete(key);
  }

  private tryCorrelate(entry: PendingTurn): CorrelatedTurnWaterfall | null {
    const { server, client } = entry;
    if (!server || !client) return null;
    if (server.traceId && client.traceId && server.traceId !== client.traceId) return null;
    this.pending.delete(`${entry.sessionId}:${entry.turnSeq}`);
    const rawTrace = client.traceId ?? server.traceId;
    const traceId = rawTrace && isValidTraceId(rawTrace) ? rawTrace : undefined;
    const w = buildTurnWaterfall(entry.turnSeq, server, client, traceId);
    for (const stage of WATERFALL_STAGES) {
      const bucket = this.samples[stage];
      if (bucket.length >= this.maxSamples) bucket.shift();
      bucket.push(w[stage]);
    }
    const endMs = this.nowMs();
    const startMs = Math.max(0, endMs - w.glass_to_glass_ms);
    const parent =
      server.parentSpanId && isValidSpanId(server.parentSpanId) ? server.parentSpanId : undefined;
    const attrs = {
      turnSeq: w.turnSeq,
      platform: w.platform,
      jitterBufferMs: w.jitterBufferMs,
      underrunCount: w.audioUnderrunCount,
    };
    const emitSpan = (
      kind: 'client_mic_release' | 'client_first_audio_play',
      s: number,
      e: number,
      d: number
    ): void => {
      this.recorder.recordSpan({
        kind,
        traceId,
        parentSpanId: parent,
        startTimeMs: s,
        endTimeMs: e,
        attributes: { ...attrs, durationMs: d },
      });
    };
    emitSpan(
      'client_mic_release',
      startMs,
      startMs + w.client_uplink_est_ms,
      w.client_uplink_est_ms
    );
    emitSpan(
      'client_first_audio_play',
      Math.max(0, endMs - w.client_playout_ms),
      endMs,
      w.client_playout_ms
    );
    log.info(w, 'Correlated glass-to-glass turn latency');
    return w;
  }
}
