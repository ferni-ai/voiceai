import { beforeEach, describe, expect, it } from 'vitest';
import { getAudioQoeCorrelator, toAudioQoeSpanAttributes } from '../index.js';

describe('AudioQoeCorrelator', () => {
  beforeEach(() => {
    getAudioQoeCorrelator().reset();
  });

  it('estimates high MOS on clean RTP and low MOS under heavy loss/concealment', () => {
    const correlator = getAudioQoeCorrelator();
    const clean = correlator.record({
      jitterMs: 5,
      packetLossPct: 0,
      concealedAudioRatio: 0,
      rttMs: 30,
      timestampMs: 1000,
    });
    const degraded = correlator.record({
      jitterMs: 120,
      packetLossPct: 8,
      concealedAudioRatio: 0.15,
      rttMs: 350,
      timestampMs: 2000,
    });

    expect(clean.estimatedMos).toBeGreaterThan(4.2);
    expect(clean.mitigation).toBe('healthy');
    expect(degraded.estimatedMos).toBeLessThan(3.0);
    expect(degraded.mitigation).toBe('escalate_audio_degradation');
  });

  it('fuses neural UTMOS/NISQA scores with E-model MOS and emits zero-PII span attributes', () => {
    const correlator = getAudioQoeCorrelator();
    const obs = correlator.record({
      jitterMs: 42,
      packetLossPct: 0.5,
      concealedAudioRatio: 0.01,
      rttMs: 60,
      neuralMos: 3.9,
      timestampMs: 1000,
    });

    expect(obs.mitigation).toBe('extend_jitter_buffer');
    expect(obs.estimatedMos).toBeGreaterThan(3.8);
    expect(obs.estimatedMos).toBeLessThan(4.3);

    const attrs = toAudioQoeSpanAttributes(obs);
    expect(attrs).toEqual({
      audioMosScore: obs.estimatedMos,
      rtpPacketLossPct: 0.5,
      rtpJitterMs: 42,
      audioConcealedRatio: 0.01,
      audioMitigation: 'extend_jitter_buffer',
    });
  });

  it('correlates RTP jitter/loss with TTFT/G2G latency across rolling samples', () => {
    const correlator = getAudioQoeCorrelator();
    for (let i = 0; i < 12; i++) {
      correlator.record({
        jitterMs: 5 + i * 5,
        packetLossPct: i * 0.5,
        concealedAudioRatio: i * 0.01,
        ttftMs: 180 + i * 25,
        g2gMs: 320 + i * 40,
        timestampMs: 1000 + i * 100,
      });
    }

    const summary = correlator.getSummary();
    expect(summary.sampleCount).toBe(12);
    expect(summary.correlations.jitterToTtftR).toBeCloseTo(1, 2);
    expect(summary.correlations.lossToG2gR).toBeCloseTo(1, 2);
    expect(summary.correlations.concealmentToMosR).toBeLessThan(-0.95);
    expect(summary.recommendedMitigation).not.toBe('healthy');
  });
});
