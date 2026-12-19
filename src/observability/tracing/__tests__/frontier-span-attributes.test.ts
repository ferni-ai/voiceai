import { describe, expect, it } from 'vitest';
import { sanitizeSpanAttributes } from '../span-attributes.js';
import { buildTurnStageAttributes } from '../outbound-trace-headers.js';
import { PipelineSpanStitcher } from '../pipeline-span-stitcher.js';

describe('frontier tracing attributes & tool span stitching', () => {
  it('accepts valid zero-PII frontier telemetry attributes and rejects out-of-range or raw PII fields', () => {
    const valid = sanitizeSpanAttributes({
      stage: 'tool_dispatch',
      kvCacheHitRatio: 0.875,
      audioMosScore: 4.35,
      rtpPacketLossPct: 0.5,
      rtpJitterMs: 14.2,
      toolAutonomyTier: 'T0_READ_ONLY',
      fromCache: true,
      isSpeculative: false,
    });
    expect(valid.rejectedCount).toBe(0);
    expect(valid.attributes).toEqual({
      stage: 'tool_dispatch',
      kvCacheHitRatio: 0.875,
      audioMosScore: 4.35,
      rtpPacketLossPct: 0.5,
      rtpJitterMs: 14.2,
      toolAutonomyTier: 'T0_READ_ONLY',
      fromCache: true,
      isSpeculative: false,
    });

    const invalid = sanitizeSpanAttributes({
      kvCacheHitRatio: 1.5,
      audioMosScore: 6.2,
      rtpPacketLossPct: -1,
      rtpJitterMs: -4,
      toolAutonomyTier: 'T9_UNKNOWN',
      rawArgs: '{"phone":"555-1234"}',
      transcript: 'caller secret text',
    });
    expect(invalid.rejectedCount).toBe(7);
    expect(invalid.attributes).toEqual({});
  });

  it('computes bounded KV-cache hit ratios and populates llm_ttft spans', () => {
    const baseInput = { sessionId: 'sess-kv', turnSeq: 1, durations: { llmTtftMs: 240 } };
    expect(
      buildTurnStageAttributes(
        'llm_ttft',
        240,
        { ...baseInput, tokenCount: 1000, cachedTokenCount: 860 },
        null
      ).kvCacheHitRatio
    ).toBe(0.86);
    expect(
      buildTurnStageAttributes(
        'llm_ttft',
        240,
        { ...baseInput, tokenCount: 1000, cachedTokenCount: 1200 },
        null
      ).kvCacheHitRatio
    ).toBe(1);
    expect(
      buildTurnStageAttributes(
        'llm_ttft',
        240,
        { ...baseInput, tokenCount: 0, cachedTokenCount: 100 },
        null
      ).kvCacheHitRatio
    ).toBeUndefined();
    expect(
      buildTurnStageAttributes(
        'llm_ttft',
        240,
        { ...baseInput, tokenCount: 100, cachedTokenCount: -5 },
        null
      ).kvCacheHitRatio
    ).toBeUndefined();

    const env = { VOICE_DISTRIBUTED_TRACING: 'on' };
    const stitcher = new PipelineSpanStitcher({ env, exporter: null, nowWallMs: () => 10_000 });
    const spans = stitcher.stitchTurnSpans({
      sessionId: 'sess-kv',
      turnSeq: 1,
      durations: { llmTtftMs: 240 },
      model: 'gemini-2.5-flash',
      tokenCount: 2000,
      cachedTokenCount: 1750,
    });
    expect(spans).toHaveLength(1);
    expect(spans[0].attributes.kvCacheHitRatio).toBe(0.875);
  });

  it('records tool_dispatch and tool_speculative_prefetch spans when tracing is on and NOOPs when off', () => {
    const offStitcher = new PipelineSpanStitcher({
      env: { VOICE_DISTRIBUTED_TRACING: 'off' },
      exporter: null,
    });
    expect(
      offStitcher.recordToolSpan({
        sessionId: 'sess-off',
        durationMs: 42,
        status: 'ok',
      })
    ).toBeNull();

    const onEnv = { VOICE_DISTRIBUTED_TRACING: 'on' };
    const stitcher = new PipelineSpanStitcher({
      env: onEnv,
      exporter: null,
      nowWallMs: () => 5000,
    });
    stitcher.runWithCall('job-1', () => {
      stitcher.bindSession('job-1', 'sess-on');
      const dispatchSpan = stitcher.recordToolSpan({
        sessionId: 'sess-on',
        durationMs: 85,
        status: 'ok',
        persona: 'ferni',
        toolAutonomyTier: 'T0_READ_ONLY',
        fromCache: false,
        isSpeculative: false,
      });
      const prefetchSpan = stitcher.recordToolSpan({
        sessionId: 'sess-on',
        durationMs: 30,
        status: 'ok',
        persona: 'ferni',
        toolAutonomyTier: 'T0_READ_ONLY',
        fromCache: true,
        isSpeculative: true,
      });

      const callTrace = stitcher.getCallTrace('sess-on');
      expect(dispatchSpan?.kind).toBe('tool_dispatch');
      expect(dispatchSpan?.traceId).toBe(callTrace?.callTraceId);
      expect(dispatchSpan?.parentSpanId).toBe(callTrace?.rootSpanId);
      expect(dispatchSpan?.attributes.toolAutonomyTier).toBe('T0_READ_ONLY');

      expect(prefetchSpan?.kind).toBe('tool_speculative_prefetch');
      expect(prefetchSpan?.attributes.fromCache).toBe(true);
      expect(prefetchSpan?.attributes.isSpeculative).toBe(true);
    });
  });
});
