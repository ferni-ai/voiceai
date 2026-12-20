/**
 * Tests for Perceptual Audio Quality (MOS) & WebRTC Telemetry Correlator
 */

import { describe, it, expect } from 'vitest';
import { correlatePerceptualAudioQuality } from '../audio-mos-correlator.js';

describe('correlatePerceptualAudioQuality', () => {
  it('reports healthy wideband MOS on clean low-jitter WebRTC turns', () => {
    const report = correlatePerceptualAudioQuality({
      sessionId: 'sess-clean',
      samples: [
        {
          turnId: 't1',
          jitterMs: 8,
          packetLossPct: 0.1,
          concealedAudioRatio: 0.005,
          rttMs: 65,
          bitrateKbps: 48,
          glassToGlassMs: 360,
        },
        {
          turnId: 't2',
          jitterMs: 12,
          packetLossPct: 0.2,
          concealedAudioRatio: 0.01,
          rttMs: 75,
          bitrateKbps: 48,
          glassToGlassMs: 390,
        },
      ],
    });

    expect(report.status).toBe('healthy');
    expect(report.meanMos).toBeGreaterThanOrEqual(4.2);
    expect(report.degradedTurnCount).toBe(0);
    expect(report.recommendedActions).toHaveLength(0);
  });

  it('detects critical perceptual degradation and strong negative MOS-latency correlation', () => {
    const report = correlatePerceptualAudioQuality({
      sessionId: 'sess-bad',
      samples: [
        {
          turnId: 't1',
          jitterMs: 10,
          packetLossPct: 0,
          concealedAudioRatio: 0,
          rttMs: 60,
          glassToGlassMs: 340,
        },
        {
          turnId: 't2',
          jitterMs: 55,
          packetLossPct: 4.5,
          concealedAudioRatio: 0.12,
          rttMs: 280,
          glassToGlassMs: 680,
        },
        {
          turnId: 't3',
          jitterMs: 110,
          packetLossPct: 10,
          concealedAudioRatio: 0.25,
          rttMs: 420,
          bitrateKbps: 14,
          glassToGlassMs: 950,
        },
      ],
    });

    expect(report.status).toBe('critical');
    expect(report.mosLatencyCorrelation).toBeLessThan(-0.8);
    expect(report.degradedTurnCount).toBe(2);
    expect(report.turns[2].degradationDrivers).toContain('plc_concealment_spike');
    expect(report.recommendedActions.length).toBeGreaterThanOrEqual(3);
  });

  it('prefers direct measuredMos (UTMOS/NISQA) when supplied while keeping estimatedMos', () => {
    const report = correlatePerceptualAudioQuality({
      sessionId: 'sess-measured',
      samples: [
        {
          turnId: 't1',
          jitterMs: 5,
          packetLossPct: 0,
          concealedAudioRatio: 0,
          rttMs: 50,
          glassToGlassMs: 320,
          measuredMos: 3.35,
        },
      ],
    });

    expect(report.status).toBe('degraded');
    expect(report.turns[0].effectiveMos).toBe(3.35);
    expect(report.turns[0].estimatedMos).toBeGreaterThan(4.2);
  });

  it('returns empty status safely when no samples are provided', () => {
    const report = correlatePerceptualAudioQuality({ sessionId: 'sess-empty', samples: [] });
    expect(report.status).toBe('empty');
    expect(report.sampleCount).toBe(0);
  });
});
