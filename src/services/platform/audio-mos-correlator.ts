/**
 * Perceptual Audio Quality (MOS) & WebRTC Telemetry Correlator
 *
 * Pure deterministic voice-quality analyzer that estimates perceptual MOS
 * (UTMOS/NISQA-aligned 1.0-5.0 scale) from WebRTC RTP transport metrics
 * (jitter, packet loss, concealed audio ratio, bitrate, RTT) and correlates
 * perceptual audio degradation with glass-to-glass turn latency.
 *
 * @module services/platform/audio-mos-correlator
 */

export interface AudioTurnSample {
  turnId: string;
  jitterMs: number;
  packetLossPct: number;
  concealedAudioRatio: number;
  rttMs: number;
  bitrateKbps?: number;
  glassToGlassMs: number;
  measuredMos?: number;
}

export interface AudioMosCorrelatorInput {
  sessionId: string;
  samples: AudioTurnSample[];
  minMosTarget?: number;
  maxGlassToGlassMs?: number;
}

interface TurnQualityAssessment {
  turnId: string;
  estimatedMos: number;
  effectiveMos: number;
  glassToGlassMs: number;
  degradationDrivers: string[];
  grade: 'excellent' | 'good' | 'fair' | 'poor';
}

interface AudioMosCorrelatorReport {
  sessionId: string;
  status: 'healthy' | 'degraded' | 'critical' | 'empty';
  sampleCount: number;
  meanMos: number;
  p10Mos: number;
  meanGlassToGlassMs: number;
  p95GlassToGlassMs: number;
  meanConcealedRatio: number;
  mosLatencyCorrelation: number;
  degradedTurnCount: number;
  recommendedActions: string[];
  turns: TurnQualityAssessment[];
}

const clamp = (v: number, lo: number, hi: number): number =>
  Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : lo;
const round3 = (v: number): number => Math.round(v * 1000) / 1000;

function estimatePerceptualMos(sample: AudioTurnSample): {
  mos: number;
  drivers: string[];
} {
  // E-model / UTMOS-inspired impairment curve starting from wideband 4.45 baseline
  let rFactor = 93.2;
  const drivers: string[] = [];

  const jitter = clamp(sample.jitterMs, 0, 500);
  if (jitter > 20) {
    rFactor -= Math.min(24, (jitter - 20) * 0.28);
    if (jitter >= 40) drivers.push('high_rtp_jitter');
  }

  const loss = clamp(sample.packetLossPct, 0, 100);
  if (loss > 0.5) {
    rFactor -= Math.min(38, loss * 3.1);
    if (loss >= 2) drivers.push('packet_loss');
  }

  const concealed = clamp(sample.concealedAudioRatio, 0, 1);
  if (concealed > 0.02) {
    rFactor -= Math.min(30, concealed * 95);
    if (concealed >= 0.08) drivers.push('plc_concealment_spike');
  }

  const rtt = clamp(sample.rttMs, 0, 2000);
  if (rtt > 180) {
    rFactor -= Math.min(18, (rtt - 180) * 0.045);
    if (rtt >= 300) drivers.push('elevated_rtt');
  }

  if (sample.bitrateKbps !== undefined && sample.bitrateKbps < 24) {
    rFactor -= Math.min(10, (24 - sample.bitrateKbps) * 0.6);
    drivers.push('low_opus_bitrate');
  }

  const r = clamp(rFactor, 0, 100);
  const rawMos = r <= 0 ? 1.0 : 1 + 0.035 * r + r * (r - 60) * (100 - r) * 7e-6;
  return { mos: round3(clamp(rawMos, 1.0, 4.5)), drivers };
}

function classifyMosGrade(mos: number): TurnQualityAssessment['grade'] {
  if (mos >= 4.0) return 'excellent';
  if (mos >= 3.6) return 'good';
  if (mos >= 3.1) return 'fair';
  return 'poor';
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.floor((sorted.length - 1) * p)));
  return sorted[idx];
}

function pearsonCorrelation(xs: number[], ys: number[]): number {
  if (xs.length < 2 || xs.length !== ys.length) return 0;
  const meanX = xs.reduce((s, v) => s + v, 0) / xs.length;
  const meanY = ys.reduce((s, v) => s + v, 0) / ys.length;
  let num = 0;
  let denX = 0;
  let denY = 0;
  for (let i = 0; i < xs.length; i++) {
    const dx = xs[i] - meanX;
    const dy = ys[i] - meanY;
    num += dx * dy;
    denX += dx * dx;
    denY += dy * dy;
  }
  const denom = Math.sqrt(denX * denY);
  return denom <= 1e-9 ? 0 : round3(clamp(num / denom, -1, 1));
}

function deriveRecommendations(params: {
  p10Mos: number;
  p95GlassToGlassMs: number;
  meanConcealedRatio: number;
  correlation: number;
  minMosTarget: number;
  maxGlassToGlassMs: number;
}): string[] {
  const actions: string[] = [];
  if (params.p10Mos < params.minMosTarget) {
    actions.push('Enable Opus FEC + DTX adaptation and widen jitter buffer floor');
  }
  if (params.meanConcealedRatio >= 0.08) {
    actions.push('Trigger TURN/region relay failover to reduce concealed audio frames');
  }
  if (params.p95GlassToGlassMs > params.maxGlassToGlassMs) {
    actions.push('Shift voice session to low-latency speculative TTS + shorter endpointing');
  }
  if (params.correlation <= -0.5) {
    actions.push('Network degradation is driving turn-latency spikes; isolate transport path');
  }
  return actions;
}

export function correlatePerceptualAudioQuality(
  input: AudioMosCorrelatorInput
): AudioMosCorrelatorReport {
  const minMosTarget = input.minMosTarget ?? 3.6;
  const maxGlassToGlassMs = input.maxGlassToGlassMs ?? 600;

  if (input.samples.length === 0) {
    return {
      sessionId: input.sessionId,
      status: 'empty',
      sampleCount: 0,
      meanMos: 0,
      p10Mos: 0,
      meanGlassToGlassMs: 0,
      p95GlassToGlassMs: 0,
      meanConcealedRatio: 0,
      mosLatencyCorrelation: 0,
      degradedTurnCount: 0,
      recommendedActions: [],
      turns: [],
    };
  }

  const turns: TurnQualityAssessment[] = input.samples.map((sample) => {
    const { mos, drivers } = estimatePerceptualMos(sample);
    const effectiveMos =
      sample.measuredMos !== undefined ? round3(clamp(sample.measuredMos, 1.0, 5.0)) : mos;
    const turnDrivers = [...drivers];
    if (sample.glassToGlassMs > maxGlassToGlassMs) turnDrivers.push('latency_sla_breach');
    return {
      turnId: sample.turnId,
      estimatedMos: mos,
      effectiveMos,
      glassToGlassMs: Math.max(0, Math.round(sample.glassToGlassMs)),
      degradationDrivers: turnDrivers,
      grade: classifyMosGrade(effectiveMos),
    };
  });

  const mosValues = turns.map((t) => t.effectiveMos);
  const latencies = turns.map((t) => t.glassToGlassMs);
  const sortedMos = [...mosValues].sort((a, b) => a - b);
  const sortedLatencies = [...latencies].sort((a, b) => a - b);

  const meanMos = round3(mosValues.reduce((s, v) => s + v, 0) / mosValues.length);
  const p10Mos = round3(percentile(sortedMos, 0.1));
  const meanGlassToGlassMs = Math.round(latencies.reduce((s, v) => s + v, 0) / latencies.length);
  const p95GlassToGlassMs = Math.round(percentile(sortedLatencies, 0.95));
  const meanConcealedRatio = round3(
    input.samples.reduce((s, x) => s + clamp(x.concealedAudioRatio, 0, 1), 0) / input.samples.length
  );
  const mosLatencyCorrelation = pearsonCorrelation(mosValues, latencies);
  const degradedTurnCount = turns.filter(
    (t) => t.effectiveMos < minMosTarget || t.glassToGlassMs > maxGlassToGlassMs
  ).length;

  const recommendedActions = deriveRecommendations({
    p10Mos,
    p95GlassToGlassMs,
    meanConcealedRatio,
    correlation: mosLatencyCorrelation,
    minMosTarget,
    maxGlassToGlassMs,
  });

  const status =
    p10Mos < 3.0 || meanMos < 3.2
      ? 'critical'
      : degradedTurnCount > 0 || p10Mos < minMosTarget
        ? 'degraded'
        : 'healthy';

  return {
    sessionId: input.sessionId,
    status,
    sampleCount: turns.length,
    meanMos,
    p10Mos,
    meanGlassToGlassMs,
    p95GlassToGlassMs,
    meanConcealedRatio,
    mosLatencyCorrelation,
    degradedTurnCount,
    recommendedActions,
    turns,
  };
}
