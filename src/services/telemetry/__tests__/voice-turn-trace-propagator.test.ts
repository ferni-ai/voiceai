import { describe, expect, it } from 'vitest';
import {
  analyzeVoiceTurnTrace,
  formatTraceparent,
  parseTraceparent,
} from '../voice-turn-trace-propagator.js';

describe('voice-turn-trace-propagator', () => {
  it('parses valid W3C traceparent headers and rejects malformed or all-zero IDs', () => {
    const valid = parseTraceparent('00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01');
    expect(valid).toEqual({
      version: '00',
      traceId: '4bf92f3577b34da6a3ce929d0e0e4736',
      spanId: '00f067aa0ba902b7',
      traceFlags: '01',
      sampled: true,
    });
    expect(valid ? formatTraceparent(valid) : '').toBe(
      '00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01'
    );
    expect(parseTraceparent('00-00000000000000000000000000000000-00f067aa0ba902b7-01')).toBeNull();
    expect(parseTraceparent('invalid-header')).toBeNull();
  });

  it('propagates traceId, identifies the bottleneck stage, and emits zero-PII OTel attributes', () => {
    const incoming = '00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01';
    const report = analyzeVoiceTurnTrace('turn-42', incoming, [
      { stage: 'webrtc_ingress', durationMs: 30, status: 'ok' },
      { stage: 'stt_final', durationMs: 110, status: 'ok' },
      { stage: 'llm_ttft', durationMs: 410, status: 'ok' },
      { stage: 'tts_first_audio', durationMs: 140, status: 'ok' },
    ]);

    expect(report.traceContext.traceId).toBe('4bf92f3577b34da6a3ce929d0e0e4736');
    expect(report.outboundTraceparent.startsWith('00-4bf92f3577b34da6a3ce929d0e0e4736-')).toBe(
      true
    );
    expect(report.totalG2gMs).toBe(690);
    expect(report.sloBreached).toBe(true);
    expect(report.bottleneckStage).toBe('llm_ttft');
    expect(report.otelAttributes['ferni.trace.inherited']).toBe(true);
    expect(report.otelAttributes['ferni.voice.bottleneck_stage']).toBe('llm_ttft');
    expect(report.otelAttributes['ferni.voice.slo_breached']).toBe(true);
  });
});
