/**
 * Bounded windowed aggregator for client WebRTC audio quality telemetry
 * received from POST /api/disconnect-diagnostic (zero PII).
 *
 * @module services/analytics/webrtc-quality-store
 */
import { createLogger } from '../../utils/safe-logger.js';
import {
  classifyMosBand,
  estimatePerceptualMos,
  type PerceptualMosBand,
} from './perceptual-audio-mos.js';
import {
  ensureWebRtcQualitySubscription,
  publishWebRtcQualitySample,
  type SyncedWebRtcQualitySample,
} from './webrtc-quality-sync.js';

const log = createLogger({ module: 'WebRtcQualityStore' });

interface WebRtcQualitySample {
  timestampMs: number;
  rttMs?: number;
  jitterMs?: number;
  packetLossRate?: number;
  concealmentRatio?: number;
  jitterBufferDelayMs?: number;
  /** Unset when the estimator threw: the sample still counts, only its MOS is missing. */
  estimatedMos?: number;
}

export interface WebRtcQualitySummary {
  sampleCount: number;
  p50RttMs: number | null;
  p95RttMs: number | null;
  p95JitterMs: number | null;
  avgPacketLossRate: number | null;
  avgConcealmentRatio: number | null;
  p95JitterBufferDelayMs: number | null;
  avgEstimatedMos: number | null;
  p10EstimatedMos: number | null;
  mosBand: PerceptualMosBand | null;
  degradedSessions: number;
}

const MAX_SAMPLES = 200;
const WINDOW_MS = 24 * 60 * 60 * 1000;
const samples: WebRtcQualitySample[] = [];
let mosFailureLogged = false;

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

function nonNegFinite(v: number | null | undefined): number | undefined {
  return typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : undefined;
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
  const rttRaw = nonNegFinite(rtcStats.roundTripTime);
  const rttMs = rttRaw !== undefined ? Math.round(rttRaw * 1000 * 100) / 100 : undefined;
  const jitterRaw = nonNegFinite(rtcStats.jitter);
  const jitterMs = jitterRaw !== undefined ? Math.round(jitterRaw * 1000 * 100) / 100 : undefined;

  const pktsReceived = nonNegFinite(rtcStats.packetsReceived);
  const pktsLost =
    typeof rtcStats.packetsLost === 'number' && Number.isFinite(rtcStats.packetsLost)
      ? rtcStats.packetsLost
      : undefined;
  const totalPkts =
    pktsReceived !== undefined && pktsLost !== undefined ? pktsReceived + pktsLost : 0;
  const fracLost = nonNegFinite(rtcStats.fractionLost);
  const packetLossRate =
    pktsReceived !== undefined && pktsLost !== undefined && totalPkts > 0
      ? Math.max(0, Math.min(1, pktsLost / totalPkts))
      : fracLost !== undefined
        ? Math.min(1, fracLost)
        : undefined;

  const concealmentRaw = nonNegFinite(rtcStats.concealmentRatio);
  const concealmentRatio = concealmentRaw !== undefined ? Math.min(1, concealmentRaw) : undefined;
  const jitterBufferDelayMs = nonNegFinite(rtcStats.jitterBufferDelayMs);

  if (
    rttMs === undefined &&
    jitterMs === undefined &&
    packetLossRate === undefined &&
    concealmentRatio === undefined &&
    jitterBufferDelayMs === undefined
  ) {
    return;
  }

  const estimatedMos = mosOf({
    rttMs,
    jitterMs,
    packetLossRate,
    concealmentRatio,
    jitterBufferDelayMs,
  });

  const sample: SyncedWebRtcQualitySample = {
    timestampMs: Date.now(),
    rttMs,
    jitterMs,
    packetLossRate,
    concealmentRatio,
    jitterBufferDelayMs,
    estimatedMos,
  };
  appendSample(sample);
  ensureWebRtcQualitySubscription(appendSample);
  publishWebRtcQualitySample(sample);
}

function appendSample(sample: SyncedWebRtcQualitySample): void {
  samples.push(sample);
  while (samples.length > MAX_SAMPLES) samples.shift();
}

/**
 * The sample's MOS, or undefined when the estimator throws: a telemetry estimate must never
 * fail the sample, or POST /api/disconnect-diagnostic 500s and skips its severity log.
 * Logged once per process, with the error's name only (no sample values).
 */
function mosOf(input: Parameters<typeof estimatePerceptualMos>[0]): number | undefined {
  try {
    return estimatePerceptualMos(input).mos;
  } catch (err) {
    if (!mosFailureLogged) {
      mosFailureLogged = true;
      log.warn(
        { error: err instanceof Error ? err.name : typeof err },
        'Perceptual MOS estimate failed; WebRTC sample kept without MOS'
      );
    }
    return undefined;
  }
}

export function getWebRtcQualitySummary(nowMs = Date.now()): WebRtcQualitySummary {
  ensureWebRtcQualitySubscription(appendSample);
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

  const mosScores = recent.map((s) => s.estimatedMos).filter((v): v is number => v !== undefined);
  const avgMosRaw = mean(mosScores);
  const avgEstimatedMos = avgMosRaw !== null ? Math.round(avgMosRaw * 100) / 100 : null;
  const p10EstimatedMos = percentile(mosScores, 10);

  return {
    sampleCount: recent.length,
    p50RttMs: percentile(rtts, 50),
    p95RttMs: percentile(rtts, 95),
    p95JitterMs: percentile(jitters, 95),
    avgPacketLossRate: mean(losses),
    avgConcealmentRatio: mean(concealments),
    p95JitterBufferDelayMs: percentile(jbDelays, 95),
    avgEstimatedMos,
    p10EstimatedMos,
    mosBand: avgEstimatedMos !== null ? classifyMosBand(avgEstimatedMos) : null,
    degradedSessions,
  };
}
