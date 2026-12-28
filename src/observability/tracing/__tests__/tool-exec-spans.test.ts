/**
 * VOICE_TRACE_TOOL_SPANS: a tool_exec span (error status when a tool failed) and the prompt
 * cache-hit percent on llm_ttft, stitched from the turn receipt. Off: the spans main stitches.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

import { TurnReceiptRecorder } from '../../../agents/shared/turn-receipt.js';
import { evaluateSampling } from '../otlp-serializer.js';
import { PipelineSpanStitcher, pipelineSpanStitcher } from '../pipeline-span-stitcher.js';
import { sanitizeSpanAttributes } from '../span-attributes.js';

afterEach(() => {
  vi.unstubAllEnvs();
});

/**
 * One real turn through the receipt recorder, whose finish() stitches the spans: the caller
 * stops, getWeather runs 240 ms and fails, the reply is spoken. Returns what was stitched.
 */
function stitchedTurn(env: Record<string, string>) {
  for (const [k, v] of Object.entries(env)) vi.stubEnv(k, v);
  pipelineSpanStitcher.getRecorder().drainSpans();
  let t = 1_760_000_000_000;
  const rec = new TurnReceiptRecorder({
    sessionId: 'sess-tool-spans',
    userId: 'user-tool-spans',
    persona: () => 'ferni',
    phoneCaller: false,
    now: () => t,
    env,
    emit: () => undefined,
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
  rec.onToolRun('c1', 'getWeather');
  t += 240;
  rec.onToolsExecuted({
    functionCalls: [{ callId: 'c1', name: 'getWeather' }],
    functionCallOutputs: [{ callId: 'c1', output: 'upstream timeout', isError: true }],
  });
  t += 160;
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
  rec.onItem({ role: 'assistant', textContent: 'It looks sunny.' });
  t += 500;
  rec.onAgentState('listening');
  return pipelineSpanStitcher
    .getRecorder()
    .drainSpans()
    .map((s) => ({
      kind: s.kind,
      durationMs: s.durationMs,
      status: s.status,
      attributes: s.attributes,
    }));
}

describe('VOICE_TRACE_TOOL_SPANS', () => {
  it('off: the spans main stitches from a real receipt, no tool_exec', () => {
    const spans = stitchedTurn({ VOICE_DISTRIBUTED_TRACING: 'on' });
    // Pinned from origin/main: the flag must leave every span as it was.
    expect(JSON.parse(JSON.stringify(spans))).toEqual(OFF_SHAPE);
  });

  it('on: a real receipt with a failed tool stitches tool_exec with error status and cache hit', () => {
    const spans = stitchedTurn({ VOICE_DISTRIBUTED_TRACING: 'on', VOICE_TRACE_TOOL_SPANS: 'on' });
    expect(spans.map((s) => s.kind)).toEqual([
      'vad_eot',
      'stt_final',
      'llm_ttft',
      'tool_exec',
      'tts_ttfb',
      'livekit_wire_push',
    ]);
    const tool = spans.find((s) => s.kind === 'tool_exec');
    expect(tool?.durationMs).toBe(240);
    expect(tool?.status).toBe('error');
    expect(tool?.attributes).toMatchObject({ toolCount: 1, toolErrorCount: 1 });
    expect(spans.find((s) => s.kind === 'llm_ttft')?.attributes.cacheHitPct).toBe(67);
    expect(spans.filter((s) => s.status === 'error').map((s) => s.kind)).toEqual(['tool_exec']);
  });

  it('on: a turn whose tools all succeeded keeps tool_exec ok, and a turn with no tool has none', () => {
    const env = { VOICE_DISTRIBUTED_TRACING: 'on', VOICE_TRACE_TOOL_SPANS: 'on' };
    const stitcher = new PipelineSpanStitcher({ exporter: null, env, nowWallMs: () => 5000 });
    const base = {
      sessionId: 'tr-on',
      persona: 'ferni',
      durations: { vadEotMs: 100, sttFinalMs: 80, llmTtftMs: 190, ttsTtfbMs: 95 },
      env,
    };
    const ok = stitcher.stitchTurnSpans({
      ...base,
      turnSeq: 1,
      durations: { ...base.durations, toolExecMs: 410 },
      toolCount: 2,
      toolErrorCount: 0,
    });
    const okTool = ok.find((s) => s.kind === 'tool_exec');
    expect(okTool?.status).toBe('ok');
    if (okTool) {
      expect(evaluateSampling(okTool, { baselineRate: 0, slowTurnThresholdMs: 2000 }).sampled).toBe(
        false
      );
    }
    const none = stitcher.stitchTurnSpans({ ...base, turnSeq: 2 });
    expect(none.map((s) => s.kind)).not.toContain('tool_exec');
  });

  it('a failed tool span is always sampled', () => {
    const env = { VOICE_DISTRIBUTED_TRACING: 'on', VOICE_TRACE_TOOL_SPANS: 'on' };
    const stitcher = new PipelineSpanStitcher({ exporter: null, env, nowWallMs: () => 5000 });
    const spans = stitcher.stitchTurnSpans({
      sessionId: 'tr-err',
      turnSeq: 1,
      durations: { llmTtftMs: 190, toolExecMs: 300, ttsTtfbMs: 95 },
      toolCount: 1,
      toolErrorCount: 1,
      env,
    });
    const tool = spans.find((s) => s.kind === 'tool_exec');
    expect(tool && evaluateSampling(tool, { baselineRate: 0, slowTurnThresholdMs: 2000 })).toEqual({
      sampled: true,
      reason: 'error',
    });
  });

  it('the new attributes are numbers only: text is rejected', () => {
    const clean = sanitizeSpanAttributes({
      cacheHitPct: 67,
      toolCount: 1,
      toolArgs: 'call Jane Doe at 555-0100',
      toolErrorCount: 'one',
    });
    expect(clean.attributes).toEqual({ cacheHitPct: 67, toolCount: 1 });
    expect(clean.rejectedCount).toBe(2);
  });
});

/** The spans origin/main d96d6fb2 stitches for stitchedTurn(), captured by running it there. */
const OFF_SHAPE: unknown[] = [
  {
    kind: 'vad_eot',
    durationMs: 310,
    status: 'ok',
    attributes: {
      turnSeq: 1,
      durationMs: 310,
      persona: 'ferni',
      platform: 'web',
      isPreemptive: false,
      isInterrupted: false,
      stage: 'vad_eot',
      status: 'ok',
    },
  },
  {
    kind: 'stt_final',
    durationMs: 90,
    status: 'ok',
    attributes: {
      turnSeq: 1,
      durationMs: 90,
      persona: 'ferni',
      platform: 'web',
      isPreemptive: false,
      isInterrupted: false,
      stage: 'stt_final',
      status: 'ok',
    },
  },
  {
    kind: 'llm_ttft',
    durationMs: 420,
    status: 'ok',
    attributes: {
      turnSeq: 1,
      durationMs: 420,
      persona: 'ferni',
      platform: 'web',
      tokenCount: 1245,
      cachedTokenCount: 800,
      isPreemptive: false,
      isInterrupted: false,
      stage: 'llm_ttft',
      status: 'ok',
    },
  },
  {
    kind: 'tts_ttfb',
    durationMs: 190,
    status: 'ok',
    attributes: {
      turnSeq: 1,
      durationMs: 190,
      persona: 'ferni',
      platform: 'web',
      isPreemptive: false,
      isInterrupted: false,
      stage: 'tts_ttfb',
      status: 'ok',
    },
  },
  {
    kind: 'livekit_wire_push',
    durationMs: 0,
    status: 'ok',
    attributes: {
      turnSeq: 1,
      durationMs: 0,
      persona: 'ferni',
      platform: 'web',
      isPreemptive: false,
      isInterrupted: false,
      stage: 'livekit_wire_push',
      status: 'ok',
    },
  },
];
