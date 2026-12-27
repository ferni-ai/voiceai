import { describe, expect, it } from 'vitest';

import { estimatePerceptualMos } from '../perceptual-audio-mos.js';
import { getWebRtcQualitySummary, recordWebRtcQualitySample } from '../webrtc-quality-store.js';

describe('perceptual-audio-mos', () => {
  it('scores clean low-latency WebRTC audio as excellent (>= 4.0 MOS)', () => {
    const clean = estimatePerceptualMos({
      rttMs: 35,
      jitterMs: 4,
      packetLossRate: 0,
      concealmentRatio: 0,
      jitterBufferDelayMs: 25,
      turnLatencyMs: 320,
    });
    expect(clean.mos).toBeGreaterThanOrEqual(4.2);
    expect(clean.band).toBe('excellent');
  });

  it('degrades MOS monotonically with packet loss, PLC concealment, and high RTT', () => {
    const good = estimatePerceptualMos({
      rttMs: 60,
      packetLossRate: 0.005,
      concealmentRatio: 0.01,
    });
    const fair = estimatePerceptualMos({
      rttMs: 220,
      packetLossRate: 0.03,
      concealmentRatio: 0.05,
    });
    const bad = estimatePerceptualMos({
      rttMs: 550,
      packetLossRate: 0.12,
      concealmentRatio: 0.2,
      turnLatencyMs: 2000,
    });

    expect(good.mos).toBeGreaterThan(fair.mos);
    expect(fair.mos).toBeGreaterThan(bad.mos);
    expect(bad.mos).toBeLessThan(3.0);
  });

  it('exposes avgEstimatedMos, p10EstimatedMos, and mosBand on WebRtcQualitySummary', () => {
    recordWebRtcQualitySample({
      roundTripTime: 0.04,
      jitter: 0.005,
      packetsReceived: 1000,
      packetsLost: 0,
      concealmentRatio: 0,
      jitterBufferDelayMs: 20,
    });
    const summary = getWebRtcQualitySummary();
    expect(summary.avgEstimatedMos).not.toBeNull();
    expect(summary.p10EstimatedMos).not.toBeNull();
    expect(summary.mosBand).toBeTruthy();
  });
});
