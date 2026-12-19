import { describe, expect, it } from 'vitest';
import { correlatePerceptualAudioTelemetry } from '../perceptual-audio-telemetry.js';

describe('perceptual-audio-telemetry', () => {
  it('reports healthy telemetry with zero mitigations for crisp low-jitter calls', () => {
    const report = correlatePerceptualAudioTelemetry([
      {
        turnId: 't1',
        utmosScore: 4.35,
        nisqaIntelligibility: 4.5,
        rtpJitterMs: 12,
        packetLossPct: 0.2,
        concealedAudioRatio: 0.01,
        turnLatencyMs: 320,
      },
      {
        turnId: 't2',
        utmosScore: 4.42,
        nisqaIntelligibility: 4.55,
        rtpJitterMs: 14,
        packetLossPct: 0.1,
        concealedAudioRatio: 0.01,
        turnLatencyMs: 340,
      },
    ]);

    expect(report.healthState).toBe('healthy');
    expect(report.recommendedActions).toEqual([]);
    expect(report.degradedTurnIds).toEqual([]);
    expect(report.p95TurnLatencyMs).toBe(340);
  });

  it('classifies degraded_network and emits Opus FEC + jitter buffer actions on RTP loss', () => {
    const report = correlatePerceptualAudioTelemetry([
      {
        turnId: 't1',
        utmosScore: 3.8,
        nisqaIntelligibility: 3.9,
        rtpJitterMs: 25,
        packetLossPct: 1.0,
        concealedAudioRatio: 0.03,
        turnLatencyMs: 360,
      },
      {
        turnId: 't2',
        utmosScore: 3.4,
        nisqaIntelligibility: 3.5,
        rtpJitterMs: 75,
        packetLossPct: 4.5,
        concealedAudioRatio: 0.16,
        turnLatencyMs: 690,
      },
    ]);

    expect(report.healthState).toBe('degraded_network');
    expect(report.rtpLatencyCorrelation).toBeGreaterThan(0.9);
    expect(report.recommendedActions).toContain('enable_opus_inband_fec');
    expect(report.recommendedActions).toContain('expand_adaptive_jitter_buffer');
    expect(report.recommendedActions).toContain('enable_low_latency_streaming_tts');
    expect(report.degradedTurnIds).toEqual(['t2']);
  });

  it('isolates degraded_synthesis when MOS drops despite clean WebRTC transport', () => {
    const report = correlatePerceptualAudioTelemetry([
      {
        turnId: 'tts-glitch',
        utmosScore: 3.25,
        nisqaIntelligibility: 3.6,
        rtpJitterMs: 8,
        packetLossPct: 0,
        concealedAudioRatio: 0,
        turnLatencyMs: 310,
      },
    ]);

    expect(report.healthState).toBe('degraded_synthesis');
    expect(report.recommendedActions).toEqual(['fallback_primary_tts_voice_tier']);
  });

  it('escalates to critical_intelligibility when NISQA clarity falls below 3.2', () => {
    const report = correlatePerceptualAudioTelemetry([
      {
        turnId: 'unintelligible',
        utmosScore: 2.7,
        nisqaIntelligibility: 2.8,
        rtpJitterMs: 65,
        packetLossPct: 6,
        concealedAudioRatio: 0.2,
        turnLatencyMs: 720,
      },
    ]);

    expect(report.healthState).toBe('critical_intelligibility');
    expect(report.degradedTurnIds).toEqual(['unintelligible']);
  });
});
