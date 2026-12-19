/**
 * Perceptual Audio Quality (UTMOS/NISQA) & WebRTC RTP Telemetry Correlator.
 *
 * Closes the observability gap between synthetic TTS quality, WebRTC transport
 * impairments (jitter, packet loss, concealed audio frames), and glass-to-glass
 * turn latency. Computes a deterministic perceptual MOS estimate (`1.0..5.0`),
 * classifies root cause (network vs synthesis vs combined), and emits real-time
 * closed-loop mitigation directives.
 *
 * @module services/platform/perceptual-audio-telemetry
 */

export interface AudioTurnTelemetrySample {
  readonly turnId: string;
  readonly utmosScore: number; // 1.0..5.0 perceptual naturalness score
  readonly nisqaIntelligibility: number; // 1.0..5.0 speech clarity score
  readonly rtpJitterMs: number;
  readonly packetLossPct: number; // 0..100
  readonly concealedAudioRatio: number; // 0..1 fraction of PLC-concealed frames
  readonly turnLatencyMs: number;
}

interface AudioQualityCorrelationReport {
  readonly sampleCount: number;
  readonly meanUtmos: number;
  readonly meanIntelligibility: number;
  readonly meanJitterMs: number;
  readonly meanPacketLossPct: number;
  readonly meanConcealedRatio: number;
  readonly p95TurnLatencyMs: number;
  readonly rtpLatencyCorrelation: number; // -1..1 Pearson r between impairment & latency
  readonly healthState:
    'healthy' | 'degraded_network' | 'degraded_synthesis' | 'critical_intelligibility';
  readonly recommendedActions: readonly string[];
  readonly degradedTurnIds: readonly string[];
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function round3(value: number): number {
  return Math.round(value * 1000) / 1000;
}

function percentile95(values: readonly number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.ceil(sorted.length * 0.95) - 1);
  return Math.round(sorted[idx] ?? 0);
}

function pearsonCorrelation(xs: readonly number[], ys: readonly number[]): number {
  const n = Math.min(xs.length, ys.length);
  if (n < 2) return 0;
  let sumX = 0;
  let sumY = 0;
  for (let i = 0; i < n; i += 1) {
    sumX += xs[i] ?? 0;
    sumY += ys[i] ?? 0;
  }
  const meanX = sumX / n;
  const meanY = sumY / n;
  let num = 0;
  let denX = 0;
  let denY = 0;
  for (let i = 0; i < n; i += 1) {
    const dx = (xs[i] ?? 0) - meanX;
    const dy = (ys[i] ?? 0) - meanY;
    num += dx * dy;
    denX += dx * dx;
    denY += dy * dy;
  }
  const denom = Math.sqrt(denX * denY);
  if (denom === 0) return 0;
  return round3(clamp(num / denom, -1, 1));
}

function computeNetworkImpairment(sample: AudioTurnTelemetrySample): number {
  const jitterNorm = clamp(sample.rtpJitterMs / 80, 0, 1);
  const lossNorm = clamp(sample.packetLossPct / 5, 0, 1);
  const plcNorm = clamp(sample.concealedAudioRatio / 0.15, 0, 1);
  return 0.4 * jitterNorm + 0.35 * lossNorm + 0.25 * plcNorm;
}

function classifyHealthAndActions(metrics: {
  meanUtmos: number;
  meanIntelligibility: number;
  meanJitterMs: number;
  meanPacketLossPct: number;
  meanConcealedRatio: number;
  p95TurnLatencyMs: number;
}): {
  healthState: AudioQualityCorrelationReport['healthState'];
  recommendedActions: string[];
} {
  const actions: string[] = [];
  const networkBad =
    metrics.meanJitterMs > 40 || metrics.meanPacketLossPct > 2 || metrics.meanConcealedRatio > 0.08;
  const synthesisBad = metrics.meanUtmos < 3.6 && !networkBad;
  const criticalIntelligibility = metrics.meanIntelligibility < 3.2 || metrics.meanUtmos < 3.0;

  if (metrics.meanPacketLossPct > 2) actions.push('enable_opus_inband_fec');
  if (metrics.meanJitterMs > 40 || metrics.meanConcealedRatio > 0.08) {
    actions.push('expand_adaptive_jitter_buffer');
  }
  if (metrics.meanUtmos < 3.6 && !networkBad) actions.push('fallback_primary_tts_voice_tier');
  if (metrics.p95TurnLatencyMs > 600) actions.push('enable_low_latency_streaming_tts');

  let healthState: AudioQualityCorrelationReport['healthState'] = 'healthy';
  if (criticalIntelligibility) {
    healthState = 'critical_intelligibility';
  } else if (networkBad) {
    healthState = 'degraded_network';
  } else if (synthesisBad) {
    healthState = 'degraded_synthesis';
  }

  return { healthState, recommendedActions: actions };
}

export function correlatePerceptualAudioTelemetry(
  samples: readonly AudioTurnTelemetrySample[]
): AudioQualityCorrelationReport {
  if (samples.length === 0) {
    return {
      sampleCount: 0,
      meanUtmos: 0,
      meanIntelligibility: 0,
      meanJitterMs: 0,
      meanPacketLossPct: 0,
      meanConcealedRatio: 0,
      p95TurnLatencyMs: 0,
      rtpLatencyCorrelation: 0,
      healthState: 'healthy',
      recommendedActions: [],
      degradedTurnIds: [],
    };
  }

  let utmosSum = 0;
  let intelSum = 0;
  let jitterSum = 0;
  let lossSum = 0;
  let plcSum = 0;
  const impairments: number[] = [];
  const latencies: number[] = [];
  const degradedTurnIds: string[] = [];

  for (const s of samples) {
    const utmos = clamp(s.utmosScore, 1, 5);
    const intel = clamp(s.nisqaIntelligibility, 1, 5);
    const impairment = computeNetworkImpairment(s);

    utmosSum += utmos;
    intelSum += intel;
    jitterSum += Math.max(0, s.rtpJitterMs);
    lossSum += clamp(s.packetLossPct, 0, 100);
    plcSum += clamp(s.concealedAudioRatio, 0, 1);
    impairments.push(impairment);
    latencies.push(Math.max(0, s.turnLatencyMs));

    if (utmos < 3.5 || intel < 3.4 || impairment >= 0.65) {
      degradedTurnIds.push(s.turnId);
    }
  }

  const n = samples.length;
  const meanUtmos = round3(utmosSum / n);
  const meanIntelligibility = round3(intelSum / n);
  const meanJitterMs = round3(jitterSum / n);
  const meanPacketLossPct = round3(lossSum / n);
  const meanConcealedRatio = round3(plcSum / n);
  const p95TurnLatencyMs = percentile95(latencies);
  const rtpLatencyCorrelation = pearsonCorrelation(impairments, latencies);
  const { healthState, recommendedActions } = classifyHealthAndActions({
    meanUtmos,
    meanIntelligibility,
    meanJitterMs,
    meanPacketLossPct,
    meanConcealedRatio,
    p95TurnLatencyMs,
  });

  return {
    sampleCount: n,
    meanUtmos,
    meanIntelligibility,
    meanJitterMs,
    meanPacketLossPct,
    meanConcealedRatio,
    p95TurnLatencyMs,
    rtpLatencyCorrelation,
    healthState,
    recommendedActions,
    degradedTurnIds,
  };
}
