import { describe, expect, it } from 'vitest';

import {
  correlateVoiceTurnTrace,
  parseW3CTraceparent,
  type VoiceTraceSloPolicy,
  type VoiceTraceSpan,
} from '../voice-otel-trace-correlator.js';

const TRACE_ID = '4bf92f3577b34da6a3ce929d0e0e4736';
const TRACEPARENT = `00-${TRACE_ID}-00f067aa0ba902b7-01`;

const POLICY: VoiceTraceSloPolicy = {
  targetGlassToGlassMs: 450,
  stageBudgetsMs: {
    stt: 120,
    llm_ttft: 180,
    tts_ttfa: 120,
  },
};

describe('voice-otel-trace-correlator', () => {
  it('parses valid W3C traceparent headers and rejects malformed or zero IDs', () => {
    const parsed = parseW3CTraceparent(TRACEPARENT);
    expect(parsed).toEqual({
      version: '00',
      traceId: TRACE_ID,
      parentSpanId: '00f067aa0ba902b7',
      sampled: true,
    });
    expect(
      parseW3CTraceparent('00-00000000000000000000000000000000-00f067aa0ba902b7-01')
    ).toBeNull();
    expect(parseW3CTraceparent('invalid-header')).toBeNull();
  });

  it('correlates a full voice turn, computes overlap savings, and passes SLO', () => {
    const spans: VoiceTraceSpan[] = [
      {
        spanId: 's1',
        parentSpanId: null,
        traceId: TRACE_ID,
        stage: 'webrtc_ingress',
        startMs: 1000,
        endMs: 1040,
        status: 'ok',
      },
      {
        spanId: 's2',
        parentSpanId: 's1',
        traceId: TRACE_ID,
        stage: 'livekit',
        startMs: 1040,
        endMs: 1070,
        status: 'ok',
      },
      {
        spanId: 's3',
        parentSpanId: 's2',
        traceId: TRACE_ID,
        stage: 'stt',
        startMs: 1070,
        endMs: 1170,
        status: 'ok',
      },
      {
        spanId: 's4',
        parentSpanId: 's3',
        traceId: TRACE_ID,
        stage: 'llm_ttft',
        startMs: 1170,
        endMs: 1320,
        status: 'ok',
      },
      {
        spanId: 's5',
        parentSpanId: 's4',
        traceId: TRACE_ID,
        stage: 'tts_ttfa',
        startMs: 1290,
        endMs: 1390,
        status: 'ok',
      },
    ];
    const report = correlateVoiceTurnTrace(TRACEPARENT, spans, POLICY);
    expect(report.traceparentValid).toBe(true);
    expect(report.glassToGlassMs).toBe(390);
    expect(report.parallelOverlapSavedMs).toBe(30);
    expect(report.sloMet).toBe(true);
    expect(report.bottleneckStage).toBe('llm_ttft');
    expect(report.missingRequiredStages).toEqual([]);
    expect(report.orphanSpanIds).toEqual([]);
  });

  it('flags SLO breach, bottleneck stage, missing stages, and orphan parent spans', () => {
    const spans: VoiceTraceSpan[] = [
      {
        spanId: 's1',
        parentSpanId: null,
        traceId: TRACE_ID,
        stage: 'stt',
        startMs: 1000,
        endMs: 1100,
        status: 'ok',
      },
      {
        spanId: 's2',
        parentSpanId: 'missing-parent',
        traceId: TRACE_ID,
        stage: 'llm_ttft',
        startMs: 1100,
        endMs: 1450,
        status: 'ok',
      },
      {
        spanId: 's3',
        parentSpanId: 's2',
        traceId: TRACE_ID,
        stage: 'tts_ttfa',
        startMs: 1450,
        endMs: 1550,
        status: 'error',
      },
    ];
    const report = correlateVoiceTurnTrace(TRACEPARENT, spans, POLICY);
    expect(report.sloMet).toBe(false);
    expect(report.bottleneckStage).toBe('llm_ttft');
    expect(report.missingRequiredStages).toEqual(['webrtc_ingress', 'livekit']);
    expect(report.orphanSpanIds).toEqual(['s2']);
    expect(report.errorStages).toEqual(['tts_ttfa']);
  });

  it('handles empty span sets safely without throwing', () => {
    const report = correlateVoiceTurnTrace(TRACEPARENT, [], POLICY);
    expect(report.sloMet).toBe(false);
    expect(report.glassToGlassMs).toBe(0);
    expect(report.missingRequiredStages).toHaveLength(5);
  });
});
