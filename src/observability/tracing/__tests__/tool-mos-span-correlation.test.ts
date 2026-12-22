import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  newAttribution,
  stitchReceiptSpans,
  type TimedTurn,
} from '../../../agents/shared/turn-receipt-timing.js';
import { evaluateSampling, serializeOtlpTracePayload } from '../otlp-serializer.js';
import { PipelineSpanStitcher, pipelineSpanStitcher } from '../pipeline-span-stitcher.js';
import { sanitizeSpanAttributes } from '../span-attributes.js';

const mockRtc = vi.hoisted(() => ({
  sampleCount: 4,
  p95RttMs: 142,
  avgPacketLossRate: 0.0125,
  avgEstimatedMos: 3.92,
}));

vi.mock('../../../services/analytics/webrtc-quality-store.js', () => ({
  getWebRtcQualitySummary: () => mockRtc,
}));

function makeTurn(): TimedTurn {
  const eou: NonNullable<TimedTurn['eou']> = {
    type: 'eou_metrics',
    endOfUtteranceDelayMs: 120,
    transcriptionDelayMs: 90,
    lastSpeakingTimeMs: 1000,
  };
  const llm: NonNullable<TimedTurn['llm']> = {
    type: 'llm_metrics',
    ttftMs: 180,
    durationMs: 320,
    promptTokens: 4000,
    promptCachedTokens: 3600,
    completionTokens: 40,
    metadata: { modelName: 'gemini-2.5-flash' },
  };
  return { eou, llm, ttsTtfbMs: 110, ttsPushMs: 25, speakingAt: 1620, att: newAttribution() };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('VOICE_TRACE_TOOL_MOS_SPANS (tool_exec + perceptual MOS + KV-cache correlation)', () => {
  it('preserves byte-identical baseline spans when VOICE_TRACE_TOOL_MOS_SPANS is off', () => {
    const spy = vi.spyOn(pipelineSpanStitcher, 'stitchTurnSpans');
    stitchReceiptSpans(
      makeTurn(),
      {
        sessionId: 'tr-off',
        turn: 2,
        personaId: 'ferni',
        callerPath: 'web',
        preemptive: 'none',
        tokens: { prompt: 4000, promptCached: 3600, completion: 40 },
        reply: { interrupted: false },
        tools: { called: ['getWeather'], errors: 0, execMs: { getWeather: 240 } },
      },
      { VOICE_DISTRIBUTED_TRACING: 'on' }
    );
    expect(spy).toHaveBeenCalledWith(
      expect.objectContaining({
        cacheHitPct: undefined,
        toolCount: undefined,
        perceptualMos: undefined,
      })
    );
    expect(spy.mock.calls[0]?.[0].durations.toolExecMs).toBeUndefined();
  });

  it('stitches tool_exec between llm_ttft and tts_ttfb, flags tool errors, and attaches MOS + cacheHitPct', () => {
    const env = { VOICE_DISTRIBUTED_TRACING: 'on', VOICE_TRACE_TOOL_MOS_SPANS: 'on' };
    const stitcher = new PipelineSpanStitcher({ exporter: null, env, nowWallMs: () => 5000 });
    const spans = stitcher.stitchTurnSpans({
      sessionId: 'tr-on',
      turnSeq: 3,
      durations: {
        vadEotMs: 100,
        sttFinalMs: 80,
        llmTtftMs: 190,
        toolExecMs: 410,
        ttsTtfbMs: 95,
        livekitWirePushMs: 20,
      },
      persona: 'ferni',
      platform: 'ios',
      model: 'gemini-2.5-flash',
      tokenCount: 4000,
      cachedTokenCount: 3600,
      cacheHitPct: 90,
      toolCount: 2,
      toolErrorCount: 1,
      perceptualMos: 3.92,
      rttMs: 142,
      packetLossBps: 125,
      env,
    });

    expect(spans.map((s) => s.kind)).toEqual([
      'vad_eot',
      'stt_final',
      'llm_ttft',
      'tool_exec',
      'tts_ttfb',
      'livekit_wire_push',
    ]);
    const toolSpan = spans.find((s) => s.kind === 'tool_exec');
    expect(toolSpan?.status).toBe('error');
    expect(toolSpan?.attributes).toMatchObject({ toolCount: 2, toolErrorCount: 1 });
    if (toolSpan) {
      expect(evaluateSampling(toolSpan, { baselineRate: 0, slowTurnThresholdMs: 2000 })).toEqual({
        sampled: true,
        reason: 'error',
      });
    }

    const llmSpan = spans.find((s) => s.kind === 'llm_ttft');
    expect(llmSpan?.attributes.cacheHitPct).toBe(90);

    const wireSpan = spans.find((s) => s.kind === 'livekit_wire_push');
    expect(wireSpan?.attributes).toMatchObject({
      perceptualMos: 3.92,
      rttMs: 142,
      packetLossBps: 125,
    });
    if (wireSpan) {
      const otlp = serializeOtlpTracePayload([{ span: wireSpan, sampledReason: 'baseline' }]);
      const keys = otlp.resourceSpans[0]?.scopeSpans[0]?.spans[0]?.attributes.map((a) => a.key);
      expect(keys).toEqual(expect.arrayContaining(['perceptualMos', 'rttMs', 'packetLossBps']));
    }
  });

  it('wires real tool exec timings and WebRTC MOS summary from stitchReceiptSpans when flag is on', () => {
    const spy = vi.spyOn(pipelineSpanStitcher, 'stitchTurnSpans');
    stitchReceiptSpans(
      makeTurn(),
      {
        sessionId: 'tr-live',
        turn: 2,
        personaId: 'ferni',
        callerPath: 'web',
        preemptive: 'none',
        tokens: { prompt: 4000, promptCached: 3600, completion: 40 },
        reply: { interrupted: false },
        tools: {
          called: ['getWeather', 'getCalendar'],
          errors: 1,
          execMs: { getWeather: 150, getCalendar: 210 },
        },
      },
      { VOICE_DISTRIBUTED_TRACING: 'on', VOICE_TRACE_TOOL_MOS_SPANS: 'on' }
    );
    expect(spy).toHaveBeenCalledWith(
      expect.objectContaining({
        durations: expect.objectContaining({ toolExecMs: 360 }),
        cacheHitPct: 90,
        toolCount: 2,
        toolErrorCount: 1,
        perceptualMos: 3.92,
        rttMs: 142,
        packetLossBps: 125,
      })
    );

    const clean = sanitizeSpanAttributes({
      perceptualMos: 4.1,
      toolArgs: 'secret pii',
      rttMs: 'bad',
    });
    expect(clean.attributes).toEqual({ perceptualMos: 4.1 });
    expect(clean.rejectedCount).toBe(2);
  });
});
