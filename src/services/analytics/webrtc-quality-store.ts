/**
 * Bounded windowed aggregator for client WebRTC audio quality telemetry
 * received from POST /api/disconnect-diagnostic (zero PII).
 *
 * @module services/analytics/webrtc-quality-store
 */
interface WebRtcQualitySample {
  timestampMs: number;
  rttMs?: number;
  jitterMs?: number;
  packetLossRate?: number;
  concealmentRatio?: number;
  jitterBufferDelayMs?: number;
}

export interface WebRtcQualitySummary {
  sampleCount: number;
  p50RttMs: number | null;
  p95RttMs: number | null;
  p95JitterMs: number | null;
  avgPacketLossRate: number | null;
  avgConcealmentRatio: number | null;
  p95JitterBufferDelayMs: number | null;
  degradedSessions: number;
}

const MAX_SAMPLES = 200;
const WINDOW_MS = 24 * 60 * 60 * 1000;
const samples: WebRtcQualitySample[] = [];

function percentile(values: number[], p: number): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return Math.round(sorted[idx]! * 100) / 100;
}

function mean(values: number[]): number | null {
  if (values.length === 0) return null;
  return Math.round((values.reduce((a, b) => a + b, 0) / values.length) * 10_000) / 10_000;
}

export function recordWebRtcQualitySample(rtcStats?: {
  packetsLost?: number | null;
  packetsReceived?: number | null;
  jitter?: number | null;
  roundTripTime?: number | null;
  fractionLost?: number | null;
  concealmentRatio?: number | null;
  jitterBufferDelayMs?: number | null;
}): void {
  if (!rtcStats) return;
  const rttMs =
    typeof rtcStats.roundTripTime === 'number' && Number.isFinite(rtcStats.roundTripTime)
      ? Math.round(rtcStats.roundTripTime * 1000 * 100) / 100
      : undefined;
  const jitterMs =
    typeof rtcStats.jitter === 'number' && Number.isFinite(rtcStats.jitter)
      ? Math.round(rtcStats.jitter * 1000 * 100) / 100
      : undefined;
  const totalPkts = (rtcStats.packetsReceived ?? 0) + (rtcStats.packetsLost ?? 0);
  const packetLossRate =
    totalPkts > 0 && typeof rtcStats.packetsLost === 'number'
      ? Math.max(0, Math.min(1, rtcStats.packetsLost / totalPkts))
      : typeof rtcStats.fractionLost === 'number'
        ? Math.max(0, Math.min(1, rtcStats.fractionLost))
        : undefined;
  const concealmentRatio =
    typeof rtcStats.concealmentRatio === 'number' && Number.isFinite(rtcStats.concealmentRatio)
      ? Math.max(0, Math.min(1, rtcStats.concealmentRatio))
      : undefined;
  const jitterBufferDelayMs =
    typeof rtcStats.jitterBufferDelayMs === 'number' &&
    Number.isFinite(rtcStats.jitterBufferDelayMs)
      ? Math.max(0, rtcStats.jitterBufferDelayMs)
      : undefined;

  if (
    rttMs === undefined &&
    jitterMs === undefined &&
    packetLossRate === undefined &&
    concealmentRatio === undefined &&
    jitterBufferDelayMs === undefined
  ) {
    return;
  }

  samples.push({
    timestampMs: Date.now(),
    rttMs,
    jitterMs,
    packetLossRate,
    concealmentRatio,
    jitterBufferDelayMs,
  });
  while (samples.length > MAX_SAMPLES) samples.shift();
}

export function getWebRtcQualitySummary(nowMs = Date.now()): WebRtcQualitySummary {
  const cutoff = nowMs - WINDOW_MS;
  const recent = samples.filter((s) => s.timestampMs >= cutoff);
  const rtts = recent.map((s) => s.rttMs).filter((v): v is number => v !== undefined);
  const jitters = recent.map((s) => s.jitterMs).filter((v): v is number => v !== undefined);
  const losses = recent.map((s) => s.packetLossRate).filter((v): v is number => v !== undefined);
  const concealments = recent
    .map((s) => s.concealmentRatio)
    .filter((v): v is number => v !== undefined);
  const jbDelays = recent
    .map((s) => s.jitterBufferDelayMs)
    .filter((v): v is number => v !== undefined);

  const degradedSessions = recent.filter(
    (s) =>
      (s.rttMs !== undefined && s.rttMs > 300) ||
      (s.packetLossRate !== undefined && s.packetLossRate > 0.03) ||
      (s.concealmentRatio !== undefined && s.concealmentRatio > 0.05)
  ).length;

  return {
    sampleCount: recent.length,
    p50RttMs: percentile(rtts, 50),
    p95RttMs: percentile(rtts, 95),
    p95JitterMs: percentile(jitters, 95),
    avgPacketLossRate: mean(losses),
    avgConcealmentRatio: mean(concealments),
    p95JitterBufferDelayMs: percentile(jbDelays, 95),
    degradedSessions,
  };
}
