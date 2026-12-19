/**
 * Server voice pipeline span stitcher (LiveKit job -> per-turn child spans).
 * Behind VOICE_DISTRIBUTED_TRACING=off with zero-allocation NOOP flag-off parity.
 */
import { performance } from 'node:perf_hooks';

import { createLogger } from '../../utils/safe-logger.js';

import { OtlpTraceExporter } from './otlp-exporter.js';
import {
  buildToolSpanAttributes,
  buildTurnStageAttributes,
  clampNonNegativeMs,
  resolveTurnStages,
} from './outbound-trace-headers.js';
import { VoiceSpanRecorder } from './voice-span-recorder.js';
import {
  generateSpanId,
  generateTraceId,
  getActiveVoiceTrace,
  isValidSpanId,
  isValidTraceId,
  isVoiceTracingEnabled,
  runWithCallTrace,
} from './voice-trace-context.js';

import type { Env } from '../../config/env-flag.js';
import type {
  CallLaunchSpanInput,
  RustStageTimingReader,
  ToolSpanInput,
  TurnSpanStitchInput,
} from './outbound-trace-headers.js';
import type { VoiceSpan, VoiceSpanKind } from './voice-span-recorder.js';

const log = createLogger({ module: 'pipeline-span-stitcher' });
const MAX_TRACKED_CALLS = 256;
const MAX_TURNS_PER_CALL = 64;

export interface PipelineSpanStitcherOptions {
  readonly recorder?: VoiceSpanRecorder;
  readonly exporter?: OtlpTraceExporter | null;
  readonly env?: Env;
  readonly nowMonoMs?: () => number;
  readonly nowWallMs?: () => number;
  readonly rustTimingReader?: RustStageTimingReader;
}

interface TurnEntry {
  readonly turnSpanId: string;
  readonly emitted: Set<VoiceSpanKind>;
}

interface CallEntry {
  readonly jobId: string;
  sessionId?: string;
  readonly callTraceId: string;
  readonly rootSpanId: string;
  readonly startMonoMs: number;
  readonly wallOriginMs: number;
  ingestDone: boolean;
  launchDone: boolean;
  completedTurnSeq: number;
  readonly turns: Map<number, TurnEntry>;
}

export class PipelineSpanStitcher {
  private readonly recorder: VoiceSpanRecorder;
  private readonly exporter: OtlpTraceExporter | null;
  private readonly defaultEnv: Env | undefined;
  private readonly nowMonoMs: () => number;
  private readonly nowWallMs: () => number;
  private readonly rustTimingReader: RustStageTimingReader | undefined;
  private readonly calls = new Map<string, CallEntry>();

  constructor(opts: PipelineSpanStitcherOptions = {}) {
    this.defaultEnv = opts.env;
    this.nowMonoMs = opts.nowMonoMs ?? (() => performance.now());
    this.nowWallMs = opts.nowWallMs ?? (() => performance.timeOrigin + performance.now());
    this.recorder =
      opts.recorder ?? new VoiceSpanRecorder({ env: opts.env, nowMs: this.nowWallMs });
    this.exporter =
      opts.exporter !== undefined ? opts.exporter : new OtlpTraceExporter({ env: opts.env });
    this.rustTimingReader = opts.rustTimingReader;
  }

  public getRecorder(): VoiceSpanRecorder {
    return this.recorder;
  }

  public getCallTrace(key: string): { callTraceId: string; rootSpanId: string } | undefined {
    const e = this.calls.get(key);
    return e ? { callTraceId: e.callTraceId, rootSpanId: e.rootSpanId } : undefined;
  }

  public runWithCall<T>(
    jobId: string,
    fn: () => T,
    opts: { incomingTraceparent?: string; isCanary?: boolean; env?: Env } = {}
  ): T {
    const env = opts.env ?? this.defaultEnv;
    if (!isVoiceTracingEnabled(env)) return fn();
    return runWithCallTrace({ ...opts, env }, () => {
      const active = getActiveVoiceTrace(env);
      this.putCall(jobId, {
        jobId,
        callTraceId: isValidTraceId(active.callTraceId) ? active.callTraceId : generateTraceId(),
        rootSpanId: isValidSpanId(active.rootSpanId) ? active.rootSpanId : generateSpanId(),
        startMonoMs: this.nowMonoMs(),
        wallOriginMs: this.nowWallMs(),
        ingestDone: false,
        launchDone: false,
        completedTurnSeq: 0,
        turns: new Map(),
      });
      return fn();
    });
  }

  public bindSession(jobId: string, sessionId: string, env?: Env): void {
    if (!isVoiceTracingEnabled(env ?? this.defaultEnv)) return;
    const e = this.calls.get(jobId);
    if (!e) return;
    e.sessionId = sessionId;
    this.putCall(sessionId, e);
  }

  public markLivekitIngest(jobId: string, env?: Env): VoiceSpan | null {
    if (!isVoiceTracingEnabled(env ?? this.defaultEnv)) return null;
    const e = this.calls.get(jobId);
    if (!e || e.ingestDone) return null;
    e.ingestDone = true;
    const dur = Math.max(0, this.nowMonoMs() - e.startMonoMs);
    return this.emit(
      this.recorder.recordSpan({
        kind: 'livekit_ingest',
        traceId: e.callTraceId,
        parentSpanId: e.rootSpanId,
        startTimeMs: e.wallOriginMs,
        endTimeMs: e.wallOriginMs + dur,
        attributes: { platform: 'server', durationMs: dur },
      })
    );
  }

  public recordCallLaunch(input: CallLaunchSpanInput): VoiceSpan | null {
    if (!isVoiceTracingEnabled(input.env ?? this.defaultEnv)) return null;
    const e =
      (input.sessionId ? this.calls.get(input.sessionId) : undefined) ??
      this.calls.get(input.jobId);
    if (e?.launchDone) return null;
    if (e) e.launchDone = true;
    const dur =
      clampNonNegativeMs(input.jobToFirstAudioMs) ??
      clampNonNegativeMs(input.ttfwMs) ??
      (e ? Math.max(0, this.nowMonoMs() - e.startMonoMs) : 0);
    const startMs = e ? e.wallOriginMs : Math.max(0, this.nowWallMs() - dur);
    return this.emit(
      this.recorder.recordSpan({
        kind: 'call_launch',
        traceId: e?.callTraceId,
        parentSpanId: e?.rootSpanId,
        startTimeMs: startMs,
        endTimeMs: startMs + dur,
        attributes: { platform: input.platform, durationMs: dur },
      })
    );
  }

  public recordGatewayFirstAudio(
    sessionId: string,
    ttfbMs: number,
    pushMs?: number,
    env?: Env
  ): VoiceSpan | null {
    if (!isVoiceTracingEnabled(env ?? this.defaultEnv)) return null;
    const e = this.calls.get(sessionId);
    const turnSeq = (e?.completedTurnSeq ?? 0) + 1;
    const turn = e ? this.getOrCreateTurn(e, turnSeq) : undefined;
    if (turn?.emitted.has('tts_ttfb')) return null;
    const dur = clampNonNegativeMs(ttfbMs) ?? 0;
    const endMs = this.nowWallMs();
    const clampedPush = clampNonNegativeMs(pushMs);
    const span = this.emit(
      this.recorder.recordSpan({
        kind: 'tts_ttfb',
        traceId: e?.callTraceId,
        parentSpanId: turn ? turn.turnSpanId : e?.rootSpanId,
        startTimeMs: Math.max(0, endMs - dur),
        endTimeMs: endMs,
        attributes: { turnSeq, durationMs: dur, queueDepth: clampedPush },
      })
    );
    if (span && turn) turn.emitted.add('tts_ttfb');
    return span;
  }

  public stitchTurnSpans(input: TurnSpanStitchInput): VoiceSpan[] {
    const env = input.env ?? this.defaultEnv;
    if (!isVoiceTracingEnabled(env)) return [];
    const e = this.calls.get(input.sessionId);
    const turn = e ? this.getOrCreateTurn(e, input.turnSeq) : undefined;
    if (e) e.completedTurnSeq = Math.max(e.completedTurnSeq, input.turnSeq);
    const { callTraceId, parentSpanId } = this.resolveTurnIds(input, e, turn, env);
    const rust = input.rustTiming ?? this.rustTimingReader?.(input.sessionId, true) ?? null;
    const stages = resolveTurnStages(input.durations, rust);
    let cursorMs = Math.max(0, this.nowWallMs() - stages.reduce((s, [, m]) => s + (m ?? 0), 0));
    const out: VoiceSpan[] = [];
    for (const [kind, dur] of stages) {
      if (dur === undefined || turn?.emitted.has(kind)) continue;
      const span = this.emit(
        this.recorder.recordSpan({
          kind,
          traceId: callTraceId,
          parentSpanId,
          startTimeMs: cursorMs,
          endTimeMs: cursorMs + dur,
          attributes: buildTurnStageAttributes(kind, dur, input, rust),
        })
      );
      cursorMs += dur;
      if (span) {
        turn?.emitted.add(kind);
        out.push(span);
      }
    }
    if (out.length > 0) {
      log.debug({ turnSeq: input.turnSeq, spanCount: out.length }, 'Stitched pipeline turn spans');
    }
    return out;
  }

  private resolveTurnIds(
    input: TurnSpanStitchInput,
    entry: CallEntry | undefined,
    turn: TurnEntry | undefined,
    env: Env | undefined
  ): { callTraceId: string; parentSpanId: string } {
    const active = getActiveVoiceTrace(env);
    const fallbackTrace = active.noop ? generateTraceId() : active.callTraceId;
    const callTraceId =
      input.callTraceId && isValidTraceId(input.callTraceId)
        ? input.callTraceId
        : (entry?.callTraceId ?? fallbackTrace);
    const explicitParent =
      input.parentSpanId && isValidSpanId(input.parentSpanId) ? input.parentSpanId : undefined;
    const parentSpanId =
      turn?.turnSpanId ?? explicitParent ?? active.turnSpanId ?? generateSpanId();
    return { callTraceId, parentSpanId };
  }

  public recordToolSpan(input: ToolSpanInput): VoiceSpan | null {
    const env = input.env ?? this.defaultEnv;
    if (!isVoiceTracingEnabled(env)) return null;
    const e = this.calls.get(input.sessionId);
    const dur = clampNonNegativeMs(input.durationMs) ?? 0;
    const endMs = this.nowWallMs();
    return this.emit(
      this.recorder.recordSpan({
        kind: input.isSpeculative ? 'tool_speculative_prefetch' : 'tool_dispatch',
        status: input.status ?? 'ok',
        traceId: e?.callTraceId,
        parentSpanId: e?.rootSpanId,
        startTimeMs: Math.max(0, endMs - dur),
        endTimeMs: endMs,
        attributes: buildToolSpanAttributes(input, dur),
      })
    );
  }

  public endCall(jobId: string, env?: Env): void {
    if (!isVoiceTracingEnabled(env ?? this.defaultEnv)) return;
    const e = this.calls.get(jobId);
    if (!e) return;
    this.calls.delete(jobId);
    if (e.sessionId) this.calls.delete(e.sessionId);
  }

  private emit(span: VoiceSpan | null): VoiceSpan | null {
    if (span) this.exporter?.enqueue(span);
    return span;
  }

  private putCall(key: string, entry: CallEntry): void {
    if (!this.calls.has(key) && this.calls.size >= MAX_TRACKED_CALLS) {
      const oldest = this.calls.keys().next().value;
      if (oldest !== undefined) this.calls.delete(oldest);
    }
    this.calls.set(key, entry);
  }

  private getOrCreateTurn(entry: CallEntry, turnSeq: number): TurnEntry {
    const existing = entry.turns.get(turnSeq);
    if (existing) return existing;
    if (entry.turns.size >= MAX_TURNS_PER_CALL) {
      const oldest = entry.turns.keys().next().value;
      if (oldest !== undefined) entry.turns.delete(oldest);
    }
    const created: TurnEntry = { turnSpanId: generateSpanId(), emitted: new Set() };
    entry.turns.set(turnSeq, created);
    return created;
  }
}

export const pipelineSpanStitcher = new PipelineSpanStitcher();
