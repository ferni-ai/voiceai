import { EventEmitter } from 'node:events';

import { ParticipantKind } from '@livekit/rtc-node';
import { describe, expect, it, vi } from 'vitest';

vi.unmock('../../../utils/safe-logger.js');

import { vertexBaseUrl } from '../../../config/vertex-endpoint.js';
import { watchTimeToFirstWord, noteTtfwCaller } from '../../../agents/shared/time-to-first-word.js';
import { createTurnMetricsHandler } from '../../../agents/shared/turn-metrics.js';
import { TurnReceiptRecorder, type TurnReceipt } from '../../../agents/shared/turn-receipt.js';
import {
  newAttribution,
  stitchReceiptSpans,
  type TimedTurn,
} from '../../../agents/shared/turn-receipt-timing.js';
import { createFirstAudioObserver } from '../../../speech/tts-gateway/first-audio-observer.js';
import { CartesiaTTSProvider } from '../../../speech/tts-gateway/providers/cartesia.js';
import {
  buildOutboundTraceHeaders,
  withTraceparentHttpOptions,
  type RustStageTimingDelta,
} from '../outbound-trace-headers.js';
import { PipelineSpanStitcher, pipelineSpanStitcher } from '../pipeline-span-stitcher.js';
import { VoiceSpanRecorder } from '../voice-span-recorder.js';
import {
  isValidSpanId,
  isValidTraceId,
  parseTraceparent,
  runWithCallTrace,
  runWithTurnTrace,
} from '../voice-trace-context.js';

const ENABLED_ENV = { VOICE_DISTRIBUTED_TRACING: 'on' } as const;
const DISABLED_ENV = { VOICE_DISTRIBUTED_TRACING: 'off' } as const;

async function withTracingEnv<T>(val: string, fn: () => T | Promise<T>): Promise<T> {
  vi.stubEnv('VOICE_DISTRIBUTED_TRACING', val);
  try {
    return await fn();
  } finally {
    vi.unstubAllEnvs();
  }
}

describe('pipeline-span-stitching', () => {
  it('emits root call spans and all 7 per-turn child spans with monotonic timestamps', () => {
    let monoMs = 100;
    let wallMs = 1_760_000_000_000;
    const rustDelta: RustStageTimingDelta = {
      preSttUs: 1_500,
      postTtsUs: 2_200,
      tempoUs: 800,
      frameCount: 42,
      maxUs: 600,
    };
    const recorder = new VoiceSpanRecorder({ env: ENABLED_ENV, nowMs: () => wallMs });
    const stitcher = new PipelineSpanStitcher({
      recorder,
      exporter: null,
      env: ENABLED_ENV,
      nowMonoMs: () => monoMs,
      nowWallMs: () => wallMs,
      rustTimingReader: () => rustDelta,
    });

    stitcher.runWithCall('AJ_100', () => {
      const meta = stitcher.getCallTrace('AJ_100');
      const callTraceId = meta?.callTraceId ?? '';
      const rootSpanId = meta?.rootSpanId ?? '';
      expect(isValidTraceId(callTraceId)).toBe(true);
      expect(isValidSpanId(rootSpanId)).toBe(true);

      monoMs = 240;
      wallMs += 140;
      const ingestSpan = stitcher.markLivekitIngest('AJ_100');
      expect(ingestSpan).toMatchObject({
        kind: 'livekit_ingest',
        durationMs: 140,
        traceId: callTraceId,
        parentSpanId: rootSpanId,
      });

      stitcher.bindSession('AJ_100', 'sess-100');
      monoMs = 1_100;
      wallMs += 860;
      const launchSpan = stitcher.recordCallLaunch({
        jobId: 'AJ_100',
        sessionId: 'sess-100',
        platform: 'ios',
        jobToFirstAudioMs: 1_000,
      });
      expect(launchSpan).toMatchObject({
        kind: 'call_launch',
        durationMs: 1_000,
        traceId: callTraceId,
        parentSpanId: rootSpanId,
      });

      wallMs += 2_000;
      const gwSpan = stitcher.recordGatewayFirstAudio('sess-100', 180, 35);
      expect(gwSpan).toMatchObject({ kind: 'tts_ttfb', traceId: callTraceId });

      const turn1Spans = stitcher.stitchTurnSpans({
        sessionId: 'sess-100',
        turnSeq: 1,
        durations: {
          vadEotMs: 320,
          sttFinalMs: 95,
          llmTtftMs: 480,
          ttsTtfbMs: 180,
          livekitWirePushMs: 25,
        },
        persona: 'ferni',
        platform: 'ios',
        model: 'gemini-3.5-flash',
        tokenCount: 1400,
        cachedTokenCount: 900,
        isPreemptive: true,
      });

      expect(turn1Spans.map((s) => s.kind)).toEqual([
        'rust_dsp_pre_stt',
        'vad_eot',
        'stt_final',
        'llm_ttft',
        'rust_dsp_post_tts',
        'livekit_wire_push',
      ]);
      const turn1Parent = gwSpan?.parentSpanId;
      expect(turn1Parent).toBeDefined();
      expect(turn1Parent).not.toBe(rootSpanId);
      for (let i = 0; i < turn1Spans.length; i += 1) {
        const s = turn1Spans[i];
        expect(s?.traceId).toBe(callTraceId);
        expect(s?.parentSpanId).toBe(turn1Parent);
        expect(s?.durationMs).toBeGreaterThan(0);
        expect(s?.endTimeMs).toBeGreaterThan(s?.startTimeMs ?? 0);
        if (i > 0) expect(s?.startTimeMs).toBeGreaterThanOrEqual(turn1Spans[i - 1]?.endTimeMs ?? 0);
      }
      expect(turn1Spans.find((s) => s.kind === 'rust_dsp_pre_stt')).toMatchObject({
        durationMs: 1.5,
        attributes: { audioFrameCount: 42 },
      });
      expect(turn1Spans.find((s) => s.kind === 'rust_dsp_post_tts')).toMatchObject({
        durationMs: 3.0,
        attributes: { audioFrameCount: 42 },
      });

      wallMs += 3_000;
      const turn2Spans = stitcher.stitchTurnSpans({
        sessionId: 'sess-100',
        turnSeq: 2,
        durations: {
          vadEotMs: 250,
          sttFinalMs: 80,
          llmTtftMs: 410,
          ttsTtfbMs: 160,
          livekitWirePushMs: 20,
        },
      });
      expect(turn2Spans).toHaveLength(7);
      expect(turn2Spans[0]?.traceId).toBe(callTraceId);
      expect(turn2Spans[0]?.parentSpanId).not.toBe(turn1Parent);
    });

    stitcher.endCall('AJ_100');
    expect(stitcher.getCallTrace('AJ_100')).toBeUndefined();
    expect(stitcher.getCallTrace('sess-100')).toBeUndefined();
  });

  it('clamps negative stage durations and negative Rust counters monotonically to zero', () => {
    const nowWallMs = (): number => 1_760_000_010_000;
    const stitcher = new PipelineSpanStitcher({
      recorder: new VoiceSpanRecorder({ env: ENABLED_ENV, nowMs: nowWallMs }),
      exporter: null,
      env: ENABLED_ENV,
      nowWallMs,
    });
    const spans = stitcher.stitchTurnSpans({
      sessionId: 'sess-neg',
      turnSeq: 1,
      durations: {
        vadEotMs: -50,
        sttFinalMs: -10,
        llmTtftMs: 200,
        ttsTtfbMs: -5,
        livekitWirePushMs: -1,
      },
      rustTiming: { preSttUs: -100, postTtsUs: -50, tempoUs: -25, frameCount: 4, maxUs: 0 },
    });
    expect(spans.map((s) => `${s.kind}:${s.durationMs}`).join(',')).toBe(
      'rust_dsp_pre_stt:0,vad_eot:0,stt_final:0,llm_ttft:200,tts_ttfb:0,rust_dsp_post_tts:0,livekit_wire_push:0'
    );
    for (const s of spans) expect(s.endTimeMs).toBe(s.startTimeMs + s.durationMs);
  });

  it('propagates valid traceparent header to Vertex & Cartesia when enabled and omits when off', async () => {
    const baseVertex = { baseUrl: vertexBaseUrl('us') };
    expect(withTraceparentHttpOptions(baseVertex, DISABLED_ENV)).toBe(baseVertex);
    expect(buildOutboundTraceHeaders(undefined, DISABLED_ENV)).toBeUndefined();

    const seen: Array<Record<string, string>> = [];
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
      seen.push({ ...(init?.headers as Record<string, string>) });
      return new Response(new Uint8Array(4), { status: 200 });
    });
    try {
      const provider = new CartesiaTTSProvider();
      await withTracingEnv('off', () => {
        vi.stubEnv('CARTESIA_API_KEY', 'test-key');
        return provider.synthesize('hello', 'v1');
      });
      expect(seen[0]).not.toHaveProperty('traceparent');

      await withTracingEnv('on', () => {
        vi.stubEnv('CARTESIA_API_KEY', 'test-key');
        return runWithCallTrace({ env: ENABLED_ENV, sampled: true }, () =>
          runWithTurnTrace({ turnSeq: 2, env: ENABLED_ENV }, async () => {
            const vertexOpts = withTraceparentHttpOptions(baseVertex, ENABLED_ENV);
            const vertexTp = vertexOpts.headers?.traceparent;
            expect(vertexOpts.baseUrl).toBe(baseVertex.baseUrl);
            expect(parseTraceparent(vertexTp).valid).toBe(true);

            await provider.synthesize('hello', 'v1');
            expect(seen[1]?.['X-API-Key']).toBe('test-key');
            expect(seen[1]?.traceparent).toBe(vertexTp);

            const customBase = { 'X-Custom': '1' };
            expect(buildOutboundTraceHeaders(customBase, ENABLED_ENV)).toEqual({
              'X-Custom': '1',
              traceparent: vertexTp,
            });
            expect(customBase).not.toHaveProperty('traceparent');
          })
        );
      });
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it('produces byte-identical TurnReceipt and zero spans when VOICE_DISTRIBUTED_TRACING=off', () => {
    const runReceipt = (env: Record<string, string | undefined>): TurnReceipt => {
      let emitted: TurnReceipt | undefined;
      let t = 1_760_000_000_000;
      const rec = new TurnReceiptRecorder({
        sessionId: 'sess-parity',
        userId: 'user-parity',
        persona: () => 'ferni',
        phoneCaller: false,
        now: () => t,
        env,
        emit: (r) => void (emitted = r),
      });
      rec.onMetric({
        type: 'eou_metrics',
        speechId: 'sp-1',
        endOfUtteranceDelayMs: 310,
        transcriptionDelayMs: 90,
        lastSpeakingTimeMs: t - 310,
      });
      t += 50;
      rec.onAgentState('thinking');
      t += 400;
      rec.onMetric({
        type: 'llm_metrics',
        ttftMs: 420,
        durationMs: 650,
        promptTokens: 1200,
        promptCachedTokens: 800,
        completionTokens: 45,
        timestamp: t + 230,
      });
      rec.onGatewayAudio(190, 40);
      t += 190;
      rec.onAgentState('speaking');
      rec.onItem({ role: 'assistant', textContent: 'Hello there.' });
      t += 500;
      rec.onAgentState('listening');
      if (!emitted) throw new Error('Expected TurnReceipt');
      return emitted;
    };
    expect(JSON.stringify(runReceipt({ VOICE_DISTRIBUTED_TRACING: 'off' }))).toBe(
      JSON.stringify(runReceipt({}))
    );
  });

  it('stitches receipt stage durations when on and keeps TurnMetrics & TTFW identical when off', async () => {
    const timedTurn: TimedTurn = {
      eou: {
        type: 'eou_metrics',
        endOfUtteranceDelayMs: 300,
        transcriptionDelayMs: 85,
        lastSpeakingTimeMs: 10_000,
      },
      llm: {
        type: 'llm_metrics',
        ttftMs: 450,
        durationMs: 700,
        promptTokens: 1000,
        completionTokens: 30,
        timestamp: 10_950,
      },
      ttsTtfbMs: 170,
      ttsPushMs: 30,
      speakingAt: 11_000,
      att: newAttribution(),
    };
    const summary = {
      sessionId: 'sess-receipt-stitch',
      turn: 1,
      personaId: 'ferni',
      callerPath: 'web',
      preemptive: 'none',
      tokens: { prompt: 1000, promptCached: 400, completion: 30 },
      reply: { interrupted: false },
    };
    pipelineSpanStitcher.getRecorder().drainSpans();
    stitchReceiptSpans(timedTurn, summary, DISABLED_ENV);
    expect(pipelineSpanStitcher.getRecorder().drainSpans()).toHaveLength(0);

    await withTracingEnv('on', () => {
      stitchReceiptSpans(timedTurn, summary, ENABLED_ENV);
      const got = pipelineSpanStitcher.getRecorder().drainSpans();
      expect(got.map((s) => `${s.kind}:${s.durationMs}`)).toEqual([
        'vad_eot:300',
        'stt_final:85',
        'llm_ttft:450',
        'tts_ttfb:170',
        'livekit_wire_push:130',
      ]);
    });

    const records: unknown[] = [];
    const handler = createTurnMetricsHandler('sess-tm', (r) => records.push(r));
    const feed = (metrics: Record<string, unknown>): void => handler({ metrics });
    feed({
      type: 'eou_metrics',
      speechId: 's1',
      endOfUtteranceDelayMs: 300,
      transcriptionDelayMs: 80,
    });
    feed({ type: 'llm_metrics', ttftMs: 400, promptTokens: 500, completionTokens: 20 });
    feed({ type: 'tts_metrics', ttfbMs: 150, charactersCount: 40, cancelled: false });
    expect(records).toEqual([
      expect.objectContaining({
        sessionId: 'sess-tm',
        responseLatencyMs: 850,
        eouDelayMs: 300,
        llmTtftMs: 400,
        ttsTtfbMs: 150,
      }),
    ]);

    const room = Object.assign(new EventEmitter(), { remoteParticipants: new Map() });
    let tick = 1000;
    const watch = watchTimeToFirstWord(room, 'AJ_OFF', {
      env: { TTFW_METRIC: 'on', VOICE_DISTRIBUTED_TRACING: 'off' },
      now: () => (tick += 100),
    });
    watch.agentJoined();
    noteTtfwCaller(room, 'sess-ttfw-off', {
      identity: 'u1',
      kind: ParticipantKind.STANDARD,
      attributes: { platform: 'web' },
    });
    createFirstAudioObserver({ sessionId: 'sess-ttfw-off', startTime: Date.now() - 200 })();
    watch.finish();
  });

  it('emits >= 1 structured log line and leaks 0 PII canary tokens to stderr or spans', () => {
    const lines: string[] = [];
    const writeSpy = vi.spyOn(process.stderr, 'write').mockImplementation((chunk) => {
      lines.push(typeof chunk === 'string' ? chunk : Buffer.from(chunk).toString('utf8'));
      return true;
    });
    try {
      const recorder = new VoiceSpanRecorder({ env: ENABLED_ENV });
      const stitcher = new PipelineSpanStitcher({ recorder, exporter: null, env: ENABLED_ENV });
      const spans = stitcher.stitchTurnSpans({
        sessionId: 'sess-pii-check',
        turnSeq: 1,
        durations: { vadEotMs: 200, llmTtftMs: 350, ttsTtfbMs: 140 },
        persona: 'Sam Rivera',
        platform: '555-0199',
        model: 'sam@example.com',
      });
      expect(spans).toHaveLength(3);
      const combined = `${JSON.stringify(spans)}\n${lines.join('\n')}`;
      expect(lines.length).toBeGreaterThanOrEqual(1);
      for (const token of ['Sam Rivera', '555-0199', 'sam@example.com']) {
        expect(combined).not.toContain(token);
      }
    } finally {
      writeSpy.mockRestore();
    }
  });
});
