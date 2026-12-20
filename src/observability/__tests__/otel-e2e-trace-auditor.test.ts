import { describe, expect, it } from 'vitest';
import { auditVoiceE2ETrace, type VoiceTraceSpan } from '../otel-e2e-trace-auditor.js';

const HEALTHY_SPANS: VoiceTraceSpan[] = [
  { spanId: 's1', traceId: 't1', stage: 'browser.webrtc', startMs: 0, endMs: 40 },
  {
    spanId: 's2',
    parentSpanId: 's1',
    traceId: 't1',
    stage: 'cloudrun.api',
    startMs: 40,
    endMs: 90,
  },
  {
    spanId: 's3',
    parentSpanId: 's2',
    traceId: 't1',
    stage: 'livekit.room',
    startMs: 90,
    endMs: 140,
  },
  { spanId: 's4', parentSpanId: 's3', traceId: 't1', stage: 'stt', startMs: 140, endMs: 260 },
  { spanId: 's5', parentSpanId: 's4', traceId: 't1', stage: 'llm', startMs: 260, endMs: 560 },
  { spanId: 's6', parentSpanId: 's5', traceId: 't1', stage: 'tts', startMs: 560, endMs: 720 },
];

describe('auditVoiceE2ETrace', () => {
  it('returns healthy with 100% completeness for a continuous single-trace voice pipeline', () => {
    const report = auditVoiceE2ETrace({
      spans: HEALTHY_SPANS,
      config: { otelExporterEnabled: true, traceSampleRate: 0.25, sentryTracesSampleRate: 0.1 },
    });

    expect(report.verdict).toBe('healthy');
    expect(report.traceCompletenessPct).toBe(100);
    expect(report.glassToGlassMs).toBe(720);
    expect(report.unattributedGapMs).toBe(0);
    expect(report.findings).toHaveLength(0);
  });

  it('returns broken_trace when traceId splits, parent links break, or required tool hop is missing', () => {
    const brokenSpans: VoiceTraceSpan[] = [
      ...HEALTHY_SPANS.slice(0, 4),
      {
        spanId: 's5',
        parentSpanId: 'orphan',
        traceId: 't2',
        stage: 'llm',
        startMs: 260,
        endMs: 500,
      },
      { spanId: 's6', parentSpanId: 's5', traceId: 't2', stage: 'tts', startMs: 500, endMs: 640 },
    ];

    const report = auditVoiceE2ETrace({
      spans: brokenSpans,
      toolInvoked: true,
      config: { otelExporterEnabled: true, traceSampleRate: 0.5, sentryTracesSampleRate: 0.2 },
    });

    expect(report.verdict).toBe('broken_trace');
    const codes = report.findings.map((f) => f.code);
    expect(codes).toContain('MISSING_REQUIRED_STAGE');
    expect(codes).toContain('TRACE_ID_MISMATCH');
    expect(codes).toContain('BROKEN_PARENT_LINK');
  });

  it('returns degraded when Sentry trace sampling is zero or unattributed span gaps exceed threshold', () => {
    const gappySpans: VoiceTraceSpan[] = [
      { spanId: 's1', traceId: 't1', stage: 'browser.webrtc', startMs: 0, endMs: 40 },
      {
        spanId: 's2',
        parentSpanId: 's1',
        traceId: 't1',
        stage: 'cloudrun.api',
        startMs: 40,
        endMs: 80,
      },
      {
        spanId: 's3',
        parentSpanId: 's2',
        traceId: 't1',
        stage: 'livekit.room',
        startMs: 80,
        endMs: 120,
      },
      { spanId: 's4', parentSpanId: 's3', traceId: 't1', stage: 'stt', startMs: 120, endMs: 200 },
      { spanId: 's5', parentSpanId: 's4', traceId: 't1', stage: 'llm', startMs: 550, endMs: 700 },
      { spanId: 's6', parentSpanId: 's5', traceId: 't1', stage: 'tts', startMs: 700, endMs: 820 },
    ];

    const report = auditVoiceE2ETrace({
      spans: gappySpans,
      config: { otelExporterEnabled: true, traceSampleRate: 0.5, sentryTracesSampleRate: 0 },
    });

    expect(report.verdict).toBe('degraded');
    expect(report.unattributedGapMs).toBe(350);
    const codes = report.findings.map((f) => f.code);
    expect(codes).toContain('ZERO_TRACE_SAMPLE_RATE');
    expect(codes).toContain('UNATTRIBUTED_LATENCY_GAP');
  });

  it('flags disabled OTel exporter as critical broken_trace', () => {
    const report = auditVoiceE2ETrace({
      spans: HEALTHY_SPANS,
      config: { otelExporterEnabled: false, traceSampleRate: 0.2, sentryTracesSampleRate: 0.1 },
    });

    expect(report.verdict).toBe('broken_trace');
    expect(report.findings.map((f) => f.code)).toContain('OTEL_EXPORTER_DISABLED');
  });
});
