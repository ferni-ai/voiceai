/**
 * Real-Time Perceptual Voice Quality (MOS / UTMOS / RTP) Correlator
 *
 * Correlates per-turn perceptual audio quality (UTMOS / NISQA MOS) with WebRTC
 * RTP impairments (jitter, packet loss, concealed audio ratio) and stage
 * latencies (STT, LLM TTFT, TTS TTFB, network RTT) to pinpoint root causes and
 * emit adaptive real-time mitigations.
 */

export interface VoiceTurnQoeSample {
  readonly turnId: string;
  readonly timestampMs: number;
  readonly mosScore: number;
  readonly rtpJitterMs: number;
  readonly packetLossPct: number;
  readonly concealedAudioPct: number;
  readonly sttMs: number;
  readonly llmTtftMs: number;
  readonly ttsTtfbMs: number;
  readonly networkRttMs: number;
}

type VoiceQoeRootCause =
  | 'healthy'
  | 'network_transport'
  | 'tts_synthesis'
  | 'llm_inference'
  | 'stt_ingress'
  | 'multi_factor';

export interface VoiceQoeThresholds {
  readonly minHealthyMos?: number;
  readonly maxGlassToGlassMs?: number;
  readonly maxJitterMs?: number;
  readonly maxPacketLossPct?: number;
  readonly maxConcealedPct?: number;
}

interface VoiceQoeTurnDiagnosis {
  readonly turnId: string;
  readonly glassToGlassMs: number;
  readonly mosScore: number;
  readonly degraded: boolean;
  readonly rootCause: VoiceQoeRootCause;
  readonly severity: 'ok' | 'warning' | 'critical';
}

export interface VoiceQoeCorrelationReport {
  readonly sampleCount: number;
  readonly meanMos: number;
  readonly p10Mos: number;
  readonly p95GlassToGlassMs: number;
  readonly degradedTurnRate: number;
  readonly dominantRootCause: VoiceQoeRootCause;
  readonly correlations: {
    readonly jitterToMos: number;
    readonly packetLossToMos: number;
    readonly latencyToMos: number;
  };
  readonly mitigations: readonly string[];
  readonly turns: readonly VoiceQoeTurnDiagnosis[];
}

interface ResolvedThresholds {
  readonly minHealthyMos: number;
  readonly maxGlassToGlassMs: number;
  readonly maxJitterMs: number;
  readonly maxPacketLossPct: number;
  readonly maxConcealedPct: number;
}

const DEFAULT_THRESHOLDS: ResolvedThresholds = {
  minHealthyMos: 3.8,
  maxGlassToGlassMs: 650,
  maxJitterMs: 30,
  maxPacketLossPct: 2.0,
  maxConcealedPct: 5.0,
};

function round(value: number, decimals = 3): number {
  const factor = Math.pow(10, decimals);
  return Math.round(value * factor) / factor;
}

function percentile(values: readonly number[], p: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.floor((sorted.length - 1) * p)));
  return sorted.at(idx) ?? 0;
}

function pearsonCorrelation(xs: readonly number[], ys: readonly number[]): number {
  const n = Math.min(xs.length, ys.length);
  if (n < 2) return 0;

  let sumX = 0;
  let sumY = 0;
  for (let i = 0; i < n; i += 1) {
    sumX += xs.at(i) ?? 0;
    sumY += ys.at(i) ?? 0;
  }
  const meanX = sumX / n;
  const meanY = sumY / n;

  let num = 0;
  let denX = 0;
  let denY = 0;
  for (let i = 0; i < n; i += 1) {
    const dx = (xs.at(i) ?? 0) - meanX;
    const dy = (ys.at(i) ?? 0) - meanY;
    num += dx * dy;
    denX += dx * dx;
    denY += dy * dy;
  }

  const denom = Math.sqrt(denX * denY);
  if (denom === 0) return 0;
  return round(Math.max(-1, Math.min(1, num / denom)), 4);
}

function detectDegradationCauses(
  sample: VoiceTurnQoeSample,
  t: ResolvedThresholds,
  lowMos: boolean,
  networkBad: boolean
): VoiceQoeRootCause {
  const causes: VoiceQoeRootCause[] = [];
  if (networkBad) causes.push('network_transport');
  if (sample.ttsTtfbMs > t.maxGlassToGlassMs * 0.35 || (lowMos && !networkBad)) {
    causes.push('tts_synthesis');
  }
  if (sample.llmTtftMs > t.maxGlassToGlassMs * 0.45) causes.push('llm_inference');
  if (sample.sttMs > t.maxGlassToGlassMs * 0.35) causes.push('stt_ingress');
  if (causes.length === 0) return 'tts_synthesis';
  return causes.length === 1 ? (causes.at(0) ?? 'healthy') : 'multi_factor';
}

function classifyTurn(sample: VoiceTurnQoeSample, t: ResolvedThresholds): VoiceQoeTurnDiagnosis {
  const glassToGlassMs = Math.max(
    0,
    sample.sttMs + sample.llmTtftMs + sample.ttsTtfbMs + sample.networkRttMs
  );
  const lowMos = sample.mosScore < t.minHealthyMos;
  const slowTurn = glassToGlassMs > t.maxGlassToGlassMs;
  const networkBad =
    sample.rtpJitterMs > t.maxJitterMs ||
    sample.packetLossPct > t.maxPacketLossPct ||
    sample.concealedAudioPct > t.maxConcealedPct;

  if (!lowMos && !slowTurn && !networkBad) {
    return {
      turnId: sample.turnId,
      glassToGlassMs: round(glassToGlassMs, 1),
      mosScore: round(sample.mosScore, 2),
      degraded: false,
      rootCause: 'healthy',
      severity: 'ok',
    };
  }

  const rootCause = detectDegradationCauses(sample, t, lowMos, networkBad);
  const severity =
    sample.mosScore < t.minHealthyMos - 0.6 || glassToGlassMs > t.maxGlassToGlassMs * 1.6
      ? 'critical'
      : 'warning';

  return {
    turnId: sample.turnId,
    glassToGlassMs: round(glassToGlassMs, 1),
    mosScore: round(sample.mosScore, 2),
    degraded: true,
    rootCause,
    severity,
  };
}

function buildMitigations(dominant: VoiceQoeRootCause, degradedRate: number): string[] {
  if (dominant === 'healthy' && degradedRate === 0) return [];
  const actions: string[] = [];
  if (dominant === 'network_transport' || dominant === 'multi_factor') {
    actions.push('enable_opus_inband_fec_and_lower_bitrate');
    actions.push('widen_jitter_buffer_target_20ms');
  }
  if (dominant === 'tts_synthesis' || dominant === 'multi_factor') {
    actions.push('failover_tts_to_low_latency_voice_profile');
  }
  if (dominant === 'llm_inference') {
    actions.push('enforce_kv_cache_prefix_pinning_and_compact_delta');
  }
  if (dominant === 'stt_ingress') {
    actions.push('tighten_vad_endpointing_and_streaming_stt_region');
  }
  return actions;
}

function pickDominantCause(turns: readonly VoiceQoeTurnDiagnosis[]): VoiceQoeRootCause {
  const counts = new Map<VoiceQoeRootCause, number>();
  for (const turn of turns) {
    if (!turn.degraded) continue;
    counts.set(turn.rootCause, (counts.get(turn.rootCause) ?? 0) + 1);
  }
  let best: VoiceQoeRootCause = 'healthy';
  let bestCount = 0;
  for (const [cause, count] of counts.entries()) {
    if (count > bestCount) {
      best = cause;
      bestCount = count;
    }
  }
  return best;
}

export function correlateVoiceQoe(
  samples: readonly VoiceTurnQoeSample[],
  thresholds?: VoiceQoeThresholds
): VoiceQoeCorrelationReport {
  const resolved: ResolvedThresholds = {
    minHealthyMos: thresholds?.minHealthyMos ?? DEFAULT_THRESHOLDS.minHealthyMos,
    maxGlassToGlassMs: thresholds?.maxGlassToGlassMs ?? DEFAULT_THRESHOLDS.maxGlassToGlassMs,
    maxJitterMs: thresholds?.maxJitterMs ?? DEFAULT_THRESHOLDS.maxJitterMs,
    maxPacketLossPct: thresholds?.maxPacketLossPct ?? DEFAULT_THRESHOLDS.maxPacketLossPct,
    maxConcealedPct: thresholds?.maxConcealedPct ?? DEFAULT_THRESHOLDS.maxConcealedPct,
  };

  if (samples.length === 0) {
    return {
      sampleCount: 0,
      meanMos: 0,
      p10Mos: 0,
      p95GlassToGlassMs: 0,
      degradedTurnRate: 0,
      dominantRootCause: 'healthy',
      correlations: { jitterToMos: 0, packetLossToMos: 0, latencyToMos: 0 },
      mitigations: [],
      turns: [],
    };
  }

  const turns = samples.map((s) => classifyTurn(s, resolved));
  const mosValues = samples.map((s) => s.mosScore);
  const latencies = turns.map((t) => t.glassToGlassMs);
  const meanMos = round(mosValues.reduce((a, b) => a + b, 0) / samples.length, 3);
  const degradedCount = turns.filter((t) => t.degraded).length;
  const degradedTurnRate = round(degradedCount / samples.length, 4);
  const dominantRootCause = pickDominantCause(turns);

  return {
    sampleCount: samples.length,
    meanMos,
    p10Mos: round(percentile(mosValues, 0.1), 3),
    p95GlassToGlassMs: round(percentile(latencies, 0.95), 1),
    degradedTurnRate,
    dominantRootCause,
    correlations: {
      jitterToMos: pearsonCorrelation(
        samples.map((s) => s.rtpJitterMs),
        mosValues
      ),
      packetLossToMos: pearsonCorrelation(
        samples.map((s) => s.packetLossPct),
        mosValues
      ),
      latencyToMos: pearsonCorrelation(latencies, mosValues),
    },
    mitigations: buildMitigations(dominantRootCause, degradedTurnRate),
    turns,
  };
}
