import { describe, expect, it } from 'vitest';
import { getWebRtcQualitySummary, recordWebRtcQualitySample } from '../webrtc-quality-store.js';

describe('webrtc-quality-store', () => {
  it('aggregates RTT, jitter, packet loss, concealment ratio, and degraded sessions', () => {
    recordWebRtcQualitySample({
      roundTripTime: 0.08, // 80ms
      jitter: 0.012, // 12ms
      packetsReceived: 1000,
      packetsLost: 5, // 0.5%
      concealmentRatio: 0.01,
      jitterBufferDelayMs: 42.5,
    });
    recordWebRtcQualitySample({
      roundTripTime: 0.42, // 420ms -> degraded (>300ms)
      jitter: 0.045, // 45ms
      packetsReceived: 900,
      packetsLost: 100, // 10% -> degraded
      concealmentRatio: 0.12, // 12% -> degraded
      jitterBufferDelayMs: 120,
    });

    const summary = getWebRtcQualitySummary();
    expect(summary.sampleCount).toBeGreaterThanOrEqual(2);
    expect(summary.p50RttMs).toBeGreaterThanOrEqual(80);
    expect(summary.p95RttMs).toBeGreaterThanOrEqual(420);
    expect(summary.p95JitterMs).toBeGreaterThanOrEqual(45);
    expect(summary.avgPacketLossRate).toBeGreaterThan(0);
    expect(summary.avgConcealmentRatio).toBeGreaterThan(0);
    expect(summary.p95JitterBufferDelayMs).toBeGreaterThanOrEqual(120);
    expect(summary.degradedSessions).toBeGreaterThanOrEqual(1);
  });

  it('ignores empty or undefined rtcStats payloads', () => {
    const before = getWebRtcQualitySummary().sampleCount;
    recordWebRtcQualitySample(undefined);
    recordWebRtcQualitySample({});
    expect(getWebRtcQualitySummary().sampleCount).toBe(before);
  });
});
