import { describe, expect, it } from 'vitest';
import {
  attributeVoiceTurnTraceSlo,
  type VoiceTurnTraceInput,
} from '../voice-trace-slo-attributor.js';

describe('attributeVoiceTurnTraceSlo', () => {
  it('propagates valid W3C traceparent headers and reports within_slo on fast turns', () => {
    const input: VoiceTurnTraceInput = {
      callId: 'call-fast',
      turnIndex: 2,
      incomingTraceparent: '00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01',
      latencies: {
        webrtcIngressMs: 32,
        sttFinalizationMs: 75,
        promptAndCacheMs: 28,
        llmTtftMs: 110,
        toolExecutionMs: 0,
        ttsTtfbMs: 55,
      },
      promptCacheHitRatio: 0.92,
    };

    const report = attributeVoiceTurnTraceSlo(input);
    expect(report.traceparentValid).toBe(true);
    expect(report.traceId).toBe('4bf92f3577b34da6a3ce929d0e0e4736');
    expect(report.parentSpanId).toBe('00f067aa0ba902b7');
    expect(report.totalGlassToGlassMs).toBe(300);
    expect(report.sloStatus).toBe('within_slo');
    expect(report.remediationHints).toEqual([]);
  });

  it('mints deterministic trace IDs when traceparent is missing or malformed', () => {
    const input: VoiceTurnTraceInput = {
      callId: 'call-no-header',
      turnIndex: 1,
      incomingTraceparent: 'invalid-header',
      latencies: {
        webrtcIngressMs: 40,
        sttFinalizationMs: 80,
        promptAndCacheMs: 30,
        llmTtftMs: 120,
        toolExecutionMs: 20,
        ttsTtfbMs: 60,
      },
      promptCacheHitRatio: 0.9,
    };

    const first = attributeVoiceTurnTraceSlo(input);
    const second = attributeVoiceTurnTraceSlo(input);
    expect(first.traceparentValid).toBe(false);
    expect(first.traceId).toMatch(/^[0-9a-f]{32}$/);
    expect(first.parentSpanId).toMatch(/^[0-9a-f]{16}$/);
    expect(first.traceId).toBe(second.traceId);
  });

  it('pinpoints primary bottleneck and emits targeted remediation hints on SLO breach', () => {
    const input: VoiceTurnTraceInput = {
      callId: 'call-slow',
      turnIndex: 5,
      latencies: {
        webrtcIngressMs: 40,
        sttFinalizationMs: 85,
        promptAndCacheMs: 95,
        llmTtftMs: 260,
        toolExecutionMs: 140,
        ttsTtfbMs: 65,
      },
      promptCacheHitRatio: 0.42,
    };

    const report = attributeVoiceTurnTraceSlo(input);
    expect(report.sloStatus).toBe('slo_breached');
    expect(report.totalGlassToGlassMs).toBe(685);
    expect(report.sloOverrunMs).toBe(235);
    expect(report.primaryBottleneck).toBe('llm_ttft');
    expect(report.remediationHints).toContain('STABILIZE_KV_CACHE_PREFIX');
    expect(report.remediationHints).toContain('CHECK_LLM_SPECULATIVE_ROUTING');
    expect(report.remediationHints).toContain('ENABLE_SPECULATIVE_T0_PREFETCH');
  });
});
