import { describe, expect, it } from 'vitest';
import { correlateVoiceQoe, type VoiceTurnQoeSample } from '../voice-qoe-correlator.js';

describe('voice-qoe-correlator', () => {
  it('returns healthy report with zero mitigations for crisp low-latency turns', () => {
    const samples: VoiceTurnQoeSample[] = [
      {
        turnId: 't1',
        timestampMs: 1_000,
        mosScore: 4.4,
        rtpJitterMs: 8,
        packetLossPct: 0.1,
        concealedAudioPct: 0.2,
        sttMs: 90,
        llmTtftMs: 180,
        ttsTtfbMs: 110,
        networkRttMs: 40,
      },
      {
        turnId: 't2',
        timestampMs: 4_000,
        mosScore: 4.3,
        rtpJitterMs: 10,
        packetLossPct: 0.2,
        concealedAudioPct: 0.3,
        sttMs: 95,
        llmTtftMs: 170,
        ttsTtfbMs: 115,
        networkRttMs: 45,
      },
    ];

    const report = correlateVoiceQoe(samples);
    expect(report.dominantRootCause).toBe('healthy');
    expect(report.degradedTurnRate).toBe(0);
    expect(report.mitigations).toEqual([]);
    expect(report.meanMos).toBeGreaterThan(4.2);
  });

  it('attributes WebRTC packet loss + jitter degradation to network_transport with strong negative correlation', () => {
    const samples: VoiceTurnQoeSample[] = [
      {
        turnId: 't1',
        timestampMs: 1_000,
        mosScore: 4.3,
        rtpJitterMs: 10,
        packetLossPct: 0.2,
        concealedAudioPct: 0.5,
        sttMs: 100,
        llmTtftMs: 180,
        ttsTtfbMs: 110,
        networkRttMs: 45,
      },
      {
        turnId: 't2',
        timestampMs: 3_000,
        mosScore: 3.1,
        rtpJitterMs: 55,
        packetLossPct: 4.5,
        concealedAudioPct: 8.0,
        sttMs: 105,
        llmTtftMs: 185,
        ttsTtfbMs: 120,
        networkRttMs: 80,
      },
      {
        turnId: 't3',
        timestampMs: 6_000,
        mosScore: 2.6,
        rtpJitterMs: 85,
        packetLossPct: 7.5,
        concealedAudioPct: 14.0,
        sttMs: 100,
        llmTtftMs: 180,
        ttsTtfbMs: 115,
        networkRttMs: 95,
      },
    ];

    const report = correlateVoiceQoe(samples);
    expect(report.dominantRootCause).toBe('network_transport');
    expect(report.correlations.packetLossToMos).toBeLessThan(-0.95);
    expect(report.mitigations).toContain('enable_opus_inband_fec_and_lower_bitrate');
  });

  it('isolates LLM inference spikes when perceptual MOS and RTP remain healthy', () => {
    const samples: VoiceTurnQoeSample[] = [
      {
        turnId: 't1',
        timestampMs: 1_000,
        mosScore: 4.2,
        rtpJitterMs: 7,
        packetLossPct: 0.0,
        concealedAudioPct: 0.0,
        sttMs: 95,
        llmTtftMs: 620,
        ttsTtfbMs: 105,
        networkRttMs: 35,
      },
    ];

    const report = correlateVoiceQoe(samples);
    expect(report.dominantRootCause).toBe('llm_inference');
    expect(report.mitigations).toContain('enforce_kv_cache_prefix_pinning_and_compact_delta');
  });

  it('handles empty inputs and zero-variance samples gracefully', () => {
    expect(correlateVoiceQoe([]).sampleCount).toBe(0);
    const flat = correlateVoiceQoe([
      {
        turnId: 't1',
        timestampMs: 1_000,
        mosScore: 4.2,
        rtpJitterMs: 10,
        packetLossPct: 0,
        concealedAudioPct: 0,
        sttMs: 100,
        llmTtftMs: 150,
        ttsTtfbMs: 100,
        networkRttMs: 40,
      },
      {
        turnId: 't2',
        timestampMs: 2_000,
        mosScore: 4.2,
        rtpJitterMs: 10,
        packetLossPct: 0,
        concealedAudioPct: 0,
        sttMs: 100,
        llmTtftMs: 150,
        ttsTtfbMs: 100,
        networkRttMs: 40,
      },
    ]);
    expect(flat.correlations.jitterToMos).toBe(0);
    expect(flat.correlations.latencyToMos).toBe(0);
  });
});
