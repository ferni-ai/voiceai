import { beforeEach, describe, expect, it, vi } from 'vitest';

const { loggerSpy } = vi.hoisted(() => ({
  loggerSpy: {
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  },
}));

vi.mock('../../../utils/safe-logger.js', () => ({
  createLogger: () => loggerSpy,
}));

import { VoiceSpanRecorder } from '../../../observability/tracing/voice-span-recorder.js';
import { GlassToGlassCorrelator } from '../glass-to-glass-correlator.js';
import { noteTtfwCaller } from '../time-to-first-word-caller.js';
import { parseTurnClientTiming, TURN_TRACE_TOPIC } from '../time-to-first-word-record.js';

const TURN_TRACE_MAX_BYTES = 512;

const encode = (obj: unknown): Uint8Array => new TextEncoder().encode(JSON.stringify(obj));
const ON = { GLASS_TO_GLASS_TRACING: 'on', VOICE_DISTRIBUTED_TRACING: 'on' };
const OFF = { GLASS_TO_GLASS_TRACING: 'off', VOICE_DISTRIBUTED_TRACING: 'off' };
const TRACE_A = '11111111111111111111111111111111';
const TRACE_B = '22222222222222222222222222222222';
const SPAN_PARENT = 'aaaaaaaaaaaaaaaa';

function createFakeRoom() {
  const listeners = new Set<
    (payload: Uint8Array, participant?: unknown, kind?: unknown, topic?: string) => void
  >();
  return {
    listenerCount: () => listeners.size,
    on: vi.fn((_event: 'dataReceived', fn) => {
      listeners.add(fn);
    }),
    off: vi.fn((_event: 'dataReceived', fn) => {
      listeners.delete(fn);
    }),
    emit(payload: Uint8Array, topic = TURN_TRACE_TOPIC) {
      for (const fn of listeners) fn(payload, undefined, undefined, topic);
    },
  };
}

describe('parseTurnClientTiming', () => {
  it('accepts a valid bounded payload and strips untrusted fields', () => {
    const payload = encode({
      v: 1,
      turnSeq: 3,
      traceId: TRACE_A.toUpperCase(),
      platform: 'ios',
      micReleaseToAudioHeardMs: 420.4,
      agentTrackToFirstFrameMs: 38.6,
      jitterBufferMs: 22.1,
      audioUnderrunCount: 2,
      transcript: 'SECRET_PII_TRANSCRIPT',
      userEmail: 'alice@example.com',
    });
    expect(payload.byteLength).toBeLessThanOrEqual(TURN_TRACE_MAX_BYTES);
    const { timing, error } = parseTurnClientTiming(payload);
    expect(error).toBeUndefined();
    expect(timing).toEqual({
      v: 1,
      turnSeq: 3,
      traceId: TRACE_A,
      platform: 'ios',
      micReleaseToAudioHeardMs: 420,
      agentTrackToFirstFrameMs: 39,
      jitterBufferMs: 22,
      audioUnderrunCount: 2,
    });
    expect(JSON.stringify(timing)).not.toContain('SECRET_PII');
    expect(JSON.stringify(timing)).not.toContain('alice@example.com');
  });

  it('rejects payloads > 512 bytes, negative offsets, NaN/non-finite, and bad versions', () => {
    const oversized = encode({
      v: 1,
      turnSeq: 1,
      micReleaseToAudioHeardMs: 300,
      pad: 'x'.repeat(TURN_TRACE_MAX_BYTES),
    });
    expect(oversized.byteLength).toBeGreaterThan(TURN_TRACE_MAX_BYTES);
    expect(parseTurnClientTiming(oversized).timing).toBeNull();
    expect(parseTurnClientTiming(new Uint8Array(0)).timing).toBeNull();
    expect(parseTurnClientTiming(new TextEncoder().encode('{bad json')).timing).toBeNull();
    expect(parseTurnClientTiming(encode([1, 2, 3])).timing).toBeNull();
    expect(
      parseTurnClientTiming(encode({ v: 2, turnSeq: 1, micReleaseToAudioHeardMs: 200 })).timing
    ).toBeNull();
    expect(
      parseTurnClientTiming(encode({ v: 1, turnSeq: 0, micReleaseToAudioHeardMs: 200 })).timing
    ).toBeNull();
    expect(
      parseTurnClientTiming(encode({ v: 1, turnSeq: 1, micReleaseToAudioHeardMs: -10 })).timing
    ).toBeNull();
    expect(
      parseTurnClientTiming(encode({ v: 1, turnSeq: 1, micReleaseToAudioHeardMs: 999_999 })).timing
    ).toBeNull();
    expect(
      parseTurnClientTiming(
        encode({ v: 1, turnSeq: 1, micReleaseToAudioHeardMs: 300, agentTrackToFirstFrameMs: -5 })
      ).timing
    ).toBeNull();
    expect(
      parseTurnClientTiming(
        encode({ v: 1, turnSeq: 1, micReleaseToAudioHeardMs: 300, jitterBufferMs: -1 })
      ).timing
    ).toBeNull();
    expect(
      parseTurnClientTiming(
        encode({ v: 1, turnSeq: 1, micReleaseToAudioHeardMs: 300, audioUnderrunCount: -1 })
      ).timing
    ).toBeNull();
    expect(
      parseTurnClientTiming(encode({ v: 1, turnSeq: 1, micReleaseToAudioHeardMs: 'NaN' })).timing
    ).toBeNull();
  });
});

describe('GlassToGlassCorrelator', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('is strictly no-op when GLASS_TO_GLASS_TRACING=off (zero listeners, spans, logs, state)', () => {
    const recorder = new VoiceSpanRecorder({ env: ON });
    const correlator = new GlassToGlassCorrelator({ recorder, env: OFF });
    const room = createFakeRoom();
    const detach = correlator.attachRoom(room, 'job-off');

    expect(room.on).not.toHaveBeenCalled();
    expect(room.listenerCount()).toBe(0);
    expect(
      correlator.recordServerTurn({
        sessionId: 'sess-off',
        turnSeq: 1,
        vadEotMs: 100,
        sttMs: 80,
        llmTtftMs: 200,
        ttsTtfbMs: 90,
      })
    ).toBeNull();
    expect(
      correlator.recordClientPayload(
        'sess-off',
        encode({ v: 1, turnSeq: 1, platform: 'web', micReleaseToAudioHeardMs: 600 })
      )
    ).toBeNull();
    expect(correlator.getPendingCount()).toBe(0);
    expect(correlator.getWaterfallHistogram().glass_to_glass_ms.count).toBe(0);
    expect(recorder.getSpans()).toHaveLength(0);
    expect(loggerSpy.info).not.toHaveBeenCalled();
    expect(loggerSpy.debug).not.toHaveBeenCalled();
    detach();
  });

  it('is invariant to +90s device wall-clock skew and correlates both arrival orders', () => {
    let clockMs = 1_700_000_000_000;
    const recorder = new VoiceSpanRecorder({ env: ON });
    const correlator = new GlassToGlassCorrelator({ recorder, env: ON, nowMs: () => clockMs });

    // Device clock is +90,000 ms ahead of server, but payload carries strictly relative monotonic ms.
    const skewedDeviceClockMs = clockMs + 90_000;
    const deviceMicRelease = skewedDeviceClockMs;
    const deviceAudioHeard = skewedDeviceClockMs + 650;
    const relativeG2g = deviceAudioHeard - deviceMicRelease;

    // Order 1: server arrives first, then client
    expect(
      correlator.recordServerTurn({
        sessionId: 'sess-skew',
        turnSeq: 1,
        traceId: TRACE_A,
        parentSpanId: SPAN_PARENT,
        rustDspPreSttMs: 12,
        vadEotMs: 110,
        sttMs: 85,
        llmTtftMs: 220,
        ttsTtfbMs: 95,
        rustDspPostTtsMs: 8,
        livekitWirePushMs: 10,
      })
    ).toBeNull();

    const w1 = correlator.recordClientPayload(
      'sess-skew',
      encode({
        v: 1,
        turnSeq: 1,
        traceId: TRACE_A,
        platform: 'ios',
        micReleaseToAudioHeardMs: relativeG2g,
        agentTrackToFirstFrameMs: 40,
        jitterBufferMs: 18,
        audioUnderrunCount: 0,
      })
    );
    expect(w1).toEqual({
      turnSeq: 1,
      traceId: TRACE_A,
      platform: 'ios',
      client_uplink_est_ms: 70, // 650 - (12+8+110+85+220+95+10) - 40
      rust_dsp_ms: 20,
      vad_eot_ms: 110,
      stt_ms: 85,
      llm_ttft_ms: 220,
      tts_ttfb_ms: 95,
      client_playout_ms: 40,
      glass_to_glass_ms: 650,
      jitterBufferMs: 18,
      audioUnderrunCount: 0,
    });

    // Order 2: client arrives first via room dataReceived after session binding, then server spans
    const room = createFakeRoom();
    const detach = correlator.attachRoom(room, 'job-2');
    noteTtfwCaller(room, 'sess-room', { identity: 'caller-1' });
    room.emit(
      encode({
        v: 1,
        turnSeq: 2,
        traceId: TRACE_B,
        platform: 'web',
        micReleaseToAudioHeardMs: 500,
        agentTrackToFirstFrameMs: 30,
      })
    );
    expect(correlator.getPendingCount()).toBe(1);

    const w2 = correlator.recordServerTurn({
      sessionId: 'sess-room',
      turnSeq: 2,
      traceId: TRACE_B,
      parentSpanId: SPAN_PARENT,
      vadEotMs: 100,
      sttMs: 70,
      llmTtftMs: 180,
      ttsTtfbMs: 70,
    });
    expect(w2?.glass_to_glass_ms).toBe(500);
    expect(w2?.client_uplink_est_ms).toBe(50);
    expect(w2?.platform).toBe('web');

    // Recorded spans into VoiceSpanRecorder
    const spans = recorder.getSpans();
    expect(spans.map((s) => s.kind)).toEqual([
      'client_mic_release',
      'client_first_audio_play',
      'client_mic_release',
      'client_first_audio_play',
    ]);
    expect(spans[0]?.traceId).toBe(TRACE_A);
    expect(spans[0]?.parentSpanId).toBe(SPAN_PARENT);
    expect(spans[1]?.attributes.jitterBufferMs).toBe(18);

    detach();
    expect(room.listenerCount()).toBe(0);
    clockMs += 1_000;
  });

  it('computes accurate p50/p95/p99 waterfall histograms across 100 turns', () => {
    const recorder = new VoiceSpanRecorder({ env: ON });
    const correlator = new GlassToGlassCorrelator({ recorder, env: ON });

    for (let i = 1; i <= 100; i++) {
      correlator.recordServerTurn({
        sessionId: 'sess-hist',
        turnSeq: i,
        rustDspPreSttMs: i,
        vadEotMs: i * 2,
        sttMs: i * 3,
        llmTtftMs: i * 4,
        ttsTtfbMs: i * 5,
      });
      correlator.recordClientTiming('sess-hist', {
        v: 1,
        turnSeq: i,
        platform: 'web',
        micReleaseToAudioHeardMs: i * 20,
        agentTrackToFirstFrameMs: i * 2,
      });
    }

    const hist = correlator.getWaterfallHistogram();
    expect(hist.rust_dsp_ms).toEqual({ count: 100, p50: 50, p95: 95, p99: 99 });
    expect(hist.vad_eot_ms).toEqual({ count: 100, p50: 100, p95: 190, p99: 198 });
    expect(hist.stt_ms).toEqual({ count: 100, p50: 150, p95: 285, p99: 297 });
    expect(hist.llm_ttft_ms).toEqual({ count: 100, p50: 200, p95: 380, p99: 396 });
    expect(hist.tts_ttfb_ms).toEqual({ count: 100, p50: 250, p95: 475, p99: 495 });
    expect(hist.client_playout_ms).toEqual({ count: 100, p50: 100, p95: 190, p99: 198 });
    expect(hist.client_uplink_est_ms).toEqual({ count: 100, p50: 150, p95: 285, p99: 297 });
    expect(hist.glass_to_glass_ms).toEqual({ count: 100, p50: 1000, p95: 1900, p99: 1980 });
  });

  it('enforces 15s grace window, bounded map capacity, trace mismatch rejection, and zero-PII logs', () => {
    let clockMs = 1_000_000;
    const recorder = new VoiceSpanRecorder({ env: ON });
    const correlator = new GlassToGlassCorrelator({
      recorder,
      env: ON,
      nowMs: () => clockMs,
      graceMs: 15_000,
      maxPending: 3,
    });

    // Trace mismatch refuses correlation
    correlator.recordServerTurn({ sessionId: 'sess-m', turnSeq: 1, traceId: TRACE_A });
    expect(
      correlator.recordClientTiming('sess-m', {
        v: 1,
        turnSeq: 1,
        traceId: TRACE_B,
        micReleaseToAudioHeardMs: 300,
      })
    ).toBeNull();

    // Bounded capacity (maxPending=3)
    correlator.recordServerTurn({ sessionId: 's1', turnSeq: 1 });
    correlator.recordServerTurn({ sessionId: 's2', turnSeq: 1 });
    correlator.recordServerTurn({ sessionId: 's3', turnSeq: 1 });
    expect(correlator.getPendingCount()).toBe(3);

    // 15s grace window expires stale entries
    clockMs += 15_001;
    expect(correlator.getPendingCount()).toBe(0);

    // Zero-PII logger spy with canary strings injected into sessionId, platform, and extra fields
    const piiCanaries = ['CANARY_USER_NAME', '555-867-5309', 'secret@ferni.test', 'hello world'];
    correlator.recordServerTurn({
      sessionId: 'sess-CANARY_USER_NAME-555-867-5309',
      turnSeq: 7,
      traceId: TRACE_A,
      platform: 'secret@ferni.test',
      vadEotMs: 90,
    });
    correlator.recordClientPayload(
      'sess-CANARY_USER_NAME-555-867-5309',
      encode({
        v: 1,
        turnSeq: 7,
        traceId: TRACE_A,
        platform: 'CANARY_USER_NAME',
        micReleaseToAudioHeardMs: 350,
        transcript: 'hello world',
        email: 'secret@ferni.test',
      })
    );

    const allLogOutput = JSON.stringify([
      ...loggerSpy.info.mock.calls,
      ...loggerSpy.debug.mock.calls,
      ...loggerSpy.warn.mock.calls,
      ...loggerSpy.error.mock.calls,
    ]);
    for (const canary of piiCanaries) {
      expect(allLogOutput).not.toContain(canary);
    }
    expect(allLogOutput).not.toMatch(/[\w.+-]+@[\w.-]+/);
    expect(loggerSpy.info).toHaveBeenCalledOnce();

    // Strict allowlist on logged object keys & recorded spans (rejects arbitrary injected PII fields)
    const allowedLogKeys = new Set([
      'turnSeq',
      'traceId',
      'platform',
      'client_uplink_est_ms',
      'rust_dsp_ms',
      'vad_eot_ms',
      'stt_ms',
      'llm_ttft_ms',
      'tts_ttfb_ms',
      'client_playout_ms',
      'glass_to_glass_ms',
      'jitterBufferMs',
      'audioUnderrunCount',
    ]);
    const loggedObj = loggerSpy.info.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(Object.keys(loggedObj).every((k) => allowedLogKeys.has(k))).toBe(true);
    expect(JSON.stringify(recorder.getSpans())).not.toMatch(/[\w.+-]+@[\w.-]+/);
  });
});
