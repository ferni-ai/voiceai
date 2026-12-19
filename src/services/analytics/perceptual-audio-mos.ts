/**
 * Perceptual audio quality estimator (ITU-T G.107 wideband E-Model + WebRTC PLC
 * concealment penalty) producing live MOS-LQO scores [1.0, 4.5] correlated with
 * WebRTC RTP RTT, jitter, packet loss, concealed audio ratio, and turn latency.
 *
 * Strictly zero-PII pure math; runs in O(1) per sample.
 *
 * @module services/analytics/perceptual-audio-mos
 */

export type PerceptualMosBand = 'excellent' | 'good' | 'fair' | 'poor' | 'bad';

interface PerceptualMosInput {
  /** Round-trip time in milliseconds. */
  readonly rttMs?: number;
  /** RTP inter-arrival jitter in milliseconds. */
  readonly jitterMs?: number;
  /** Fraction of lost packets in [0, 1]. */
  readonly packetLossRate?: number;
  /** Fraction of synthesized/concealed audio samples (WebRTC PLC) in [0, 1]. */
  readonly concealmentRatio?: number;
  /** Jitter buffer playout delay in milliseconds. */
  readonly jitterBufferDelayMs?: number;
  /** Optional glass-to-glass turn latency in milliseconds (conversational MOS penalty). */
  readonly turnLatencyMs?: number;
}

interface PerceptualMosEstimate {
  /** Estimated Mean Opinion Score (Listening/Conversational Quality) in [1.0, 4.5]. */
  readonly mos: number;
  /** ITU-T G.107 R-factor in [0, 100]. */
  readonly rFactor: number;
  /** Human-readable quality band. */
  readonly band: PerceptualMosBand;
}

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

/**
 * Convert an ITU-T G.107 R-factor [0, 100] into MOS [1.0, 4.5].
 */
function rFactorToMos(r: number): number {
  if (r <= 0) return 1.0;
  if (r >= 100) return 4.5;
  const mos = 1 + 0.035 * r + 7e-6 * r * (r - 60) * (100 - r);
  return round2(clamp(mos, 1.0, 4.5));
}

export function classifyMosBand(mos: number): PerceptualMosBand {
  if (mos >= 4.0) return 'excellent';
  if (mos >= 3.6) return 'good';
  if (mos >= 3.1) return 'fair';
  if (mos >= 2.6) return 'poor';
  return 'bad';
}

/**
 * Estimate perceptual voice call quality (MOS-LQO) from WebRTC RTP audio stats
 * and optional conversational turn latency.
 */
export function estimatePerceptualMos(input: PerceptualMosInput): PerceptualMosEstimate {
  const rttMs = clamp(input.rttMs ?? 40, 0, 5_000);
  const jitterMs = clamp(input.jitterMs ?? 0, 0, 1_000);
  const jitterBufferDelayMs = clamp(input.jitterBufferDelayMs ?? jitterMs * 2, 0, 2_000);
  const packetLossPct = clamp((input.packetLossRate ?? 0) * 100, 0, 100);
  const concealmentPct = clamp((input.concealmentRatio ?? 0) * 100, 0, 100);

  // One-way mouth-to-ear effective transport delay (ms)
  const oneWayDelayMs = rttMs / 2 + jitterBufferDelayMs + 20;

  // Delay impairment (Id): gentle slope below 160ms, steep conversational degradation above 160ms
  let delayImpairment = 0.024 * oneWayDelayMs;
  if (oneWayDelayMs > 160) {
    delayImpairment += 0.11 * (oneWayDelayMs - 160);
  }

  // Optional conversational turn-latency impairment above the 400ms frontier target
  if (input.turnLatencyMs !== undefined && Number.isFinite(input.turnLatencyMs)) {
    const excessTurnMs = Math.max(0, input.turnLatencyMs - 400);
    delayImpairment += Math.min(18, excessTurnMs * 0.008);
  }

  // Equipment & packet-loss + PLC concealment impairment (Ie_eff, tuned for Opus wideband)
  const effectiveLossPct = Math.max(packetLossPct, concealmentPct * 0.85);
  const lossImpairment = (95 * effectiveLossPct) / (effectiveLossPct + 11);

  // Base wideband Opus R0 = 93.2
  const rFactor = round2(clamp(93.2 - delayImpairment - lossImpairment, 0, 100));
  const mos = rFactorToMos(rFactor);
  return { mos, rFactor, band: classifyMosBand(mos) };
}
