import { describe, expect, it, vi } from 'vitest';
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

  it('rejects NaN, Infinity, negative latencies/packet counts, and null without poisoning summaries', () => {
    const before = getWebRtcQualitySummary();
    recordWebRtcQualitySample({
      roundTripTime: -1,
      jitter: -0.5,
      packetsReceived: -50,
      packetsLost: 100,
      fractionLost: Number.NaN,
      concealmentRatio: Number.POSITIVE_INFINITY,
      jitterBufferDelayMs: -10,
    });
    recordWebRtcQualitySample({
      packetsReceived: 100,
      packetsLost: Number.POSITIVE_INFINITY,
      fractionLost: null,
      roundTripTime: null,
    });
    const after = getWebRtcQualitySummary();
    expect(after.sampleCount).toBe(before.sampleCount);
    expect(after.degradedSessions).toBe(before.degradedSessions);
    expect(Number.isNaN(after.avgPacketLossRate ?? 0)).toBe(false);
    expect(after.p50RttMs === null || after.p50RttMs >= 0).toBe(true);
    expect(after.p95JitterMs === null || after.p95JitterMs >= 0).toBe(true);
  });

  it('keeps the sample without a MOS when the estimator throws', async () => {
    vi.resetModules();
    vi.doMock('../perceptual-audio-mos.js', async (importOriginal) => ({
      ...(await importOriginal<typeof import('../perceptual-audio-mos.js')>()),
      estimatePerceptualMos: () => {
        throw new Error('estimator broke');
      },
    }));
    try {
      const store = await import('../webrtc-quality-store.js'); // a fresh store, no samples yet
      expect(() => store.recordWebRtcQualitySample({ roundTripTime: 0.08 })).not.toThrow();
      const summary = store.getWebRtcQualitySummary();
      expect(summary.sampleCount).toBe(1);
      expect(summary.p50RttMs).toBe(80);
      expect(summary.avgEstimatedMos).toBeNull();
      expect(summary.p10EstimatedMos).toBeNull();
      expect(summary.mosBand).toBeNull();
    } finally {
      vi.doUnmock('../perceptual-audio-mos.js');
      vi.resetModules();
    }
  });
});
