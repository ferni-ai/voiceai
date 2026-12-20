import { describe, expect, it } from 'vitest';
import { correlateVoiceTrace } from '../otel-voice-trace-correlator.js';

const VALID_TRACE_ID = '4bf92f3577b34da6a3ce929d0e0e4736';
const VALID_TRACEPARENT = `00-${VALID_TRACE_ID}-00f067aa0ba902b7-01`;

describe('correlateVoiceTrace', () => {
  it('validates a healthy end-to-end sub-400ms voice trace and identifies the bottleneck stage', () => {
    const report = correlateVoiceTrace({
      traceparent: VALID_TRACEPARENT,
      glassToGlassBudgetMs: 400,
      spans: [
        {
          spanId: 's1',
          traceId: VALID_TRACE_ID,
          stage: 'webrtc',
          startMs: 0,
          endMs: 40,
          status: 'ok',
        },
        {
          spanId: 's2',
          parentSpanId: 's1',
          traceId: VALID_TRACE_ID,
          stage: 'stt',
          startMs: 40,
          endMs: 110,
          status: 'ok',
        },
        {
          spanId: 's3',
          parentSpanId: 's2',
          traceId: VALID_TRACE_ID,
          stage: 'llm',
          startMs: 110,
          endMs: 280,
          status: 'ok',
        },
        {
          spanId: 's4',
          parentSpanId: 's3',
          traceId: VALID_TRACE_ID,
          stage: 'tts',
          startMs: 280,
          endMs: 360,
          status: 'ok',
        },
      ],
    });

    expect(report.verdict).toBe('healthy');
    expect(report.glassToGlassMs).toBe(360);
    expect(report.bottleneckStage).toBe('llm');
    expect(report.anomalies).toHaveLength(0);
  });

  it('flags budget_breach when trace structure is valid but glass-to-glass exceeds budget', () => {
    const report = correlateVoiceTrace({
      traceparent: VALID_TRACEPARENT,
      glassToGlassBudgetMs: 400,
      spans: [
        {
          spanId: 's1',
          traceId: VALID_TRACE_ID,
          stage: 'webrtc',
          startMs: 0,
          endMs: 50,
          status: 'ok',
        },
        {
          spanId: 's2',
          parentSpanId: 's1',
          traceId: VALID_TRACE_ID,
          stage: 'stt',
          startMs: 50,
          endMs: 160,
          status: 'ok',
        },
        {
          spanId: 's3',
          parentSpanId: 's2',
          traceId: VALID_TRACE_ID,
          stage: 'llm',
          startMs: 160,
          endMs: 490,
          status: 'ok',
        },
        {
          spanId: 's4',
          parentSpanId: 's3',
          traceId: VALID_TRACE_ID,
          stage: 'tts',
          startMs: 490,
          endMs: 580,
          status: 'ok',
        },
      ],
    });

    expect(report.verdict).toBe('budget_breach');
    expect(report.glassToGlassMs).toBe(580);
    expect(report.anomalies[0]?.code).toBe('GLASS_TO_GLASS_BUDGET_BREACH');
  });

  it('flags broken_trace on invalid traceparent, orphan spans, and missing required stages', () => {
    const report = correlateVoiceTrace({
      traceparent: 'bad-header',
      spans: [
        {
          spanId: 's2',
          parentSpanId: 'missing-parent',
          traceId: VALID_TRACE_ID,
          stage: 'stt',
          startMs: 10,
          endMs: 50,
          status: 'ok',
        },
      ],
    });

    expect(report.verdict).toBe('broken_trace');
    expect(report.anomalies.map((a) => a.code)).toEqual(
      expect.arrayContaining(['INVALID_TRACEPARENT', 'ORPHAN_SPAN', 'MISSING_REQUIRED_STAGE'])
    );
    expect(report.missingStages).toEqual(['webrtc', 'llm', 'tts']);
  });

  it('detects negative clock-skew durations and span errors', () => {
    const report = correlateVoiceTrace({
      traceparent: VALID_TRACEPARENT,
      requiredStages: ['llm'],
      spans: [
        {
          spanId: 's1',
          traceId: VALID_TRACE_ID,
          stage: 'llm',
          startMs: 200,
          endMs: 150,
          status: 'error',
        },
      ],
    });

    expect(report.verdict).toBe('broken_trace');
    expect(report.anomalies.map((a) => a.code)).toEqual(
      expect.arrayContaining(['CLOCK_SKEW_OR_NEGATIVE_DURATION', 'SPAN_ERROR'])
    );
  });
});
