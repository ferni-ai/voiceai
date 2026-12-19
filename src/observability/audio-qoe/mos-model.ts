/**
 * ITU-T G.107 E-model R-factor -> perceptual MOS estimator, Pearson correlation,
 * and adaptive audio degradation mitigation selector.
 *
 * @module observability/audio-qoe/mos-model
 */

export type AudioMitigationAction =
  | 'healthy'
  | 'extend_jitter_buffer'
  | 'enable_fec_boost'
  | 'degrade_tts_bitrate'
  | 'escalate_audio_degradation';

export interface AudioQoeSampleInput {
  readonly jitterMs: number;
  readonly packetLossPct: number;
  readonly concealedAudioRatio: number;
  readonly rttMs?: number;
  readonly ttftMs?: number;
  readonly g2gMs?: number;
  /** Optional neural perceptual score (UTMOS / NISQA) in [1.0, 5.0]. */
  readonly neuralMos?: number;
  readonly timestampMs?: number;
}

export const MOS_DEGRADED_THRESHOLD = 3.6;
const MOS_CRITICAL_THRESHOLD = 3.0;
const JITTER_WARN_MS = 35;
const LOSS_WARN_PCT = 2.0;
const CONCEAL_WARN_RATIO = 0.05;

export function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, value));
}

export function round3(value: number): number {
  return Math.round(value * 1000) / 1000;
}

/**
 * Compute ITU-T G.107 simplified E-model R-factor [0, 100] and map to MOS [1.0, 4.5].
 * When a neural UTMOS/NISQA score is present, fuses 60% neural + 40% E-model.
 */
export function estimatePerceptualMos(input: AudioQoeSampleInput): {
  rFactor: number;
  mos: number;
} {
  const jitter = clamp(input.jitterMs, 0, 500);
  const lossPct = clamp(input.packetLossPct, 0, 100);
  const concealed = clamp(input.concealedAudioRatio, 0, 1);
  const rtt = clamp(input.rttMs ?? 40, 0, 2000);

  const oneWayDelayMs = rtt * 0.5 + jitter * 1.5;
  const delayImpairment =
    oneWayDelayMs <= 160
      ? 0.024 * oneWayDelayMs
      : 0.024 * oneWayDelayMs + 0.11 * (oneWayDelayMs - 160);
  const effectiveLoss = lossPct + concealed * 100 * 0.65;
  const equipmentImpairment =
    2.5 * effectiveLoss + (effectiveLoss > 5 ? (effectiveLoss - 5) * 1.4 : 0);

  const rFactor = clamp(93.2 - delayImpairment - equipmentImpairment, 0, 100);
  const eModelMos =
    rFactor <= 0
      ? 1.0
      : rFactor >= 100
        ? 4.5
        : clamp(1 + 0.035 * rFactor + 7e-6 * rFactor * (rFactor - 60) * (100 - rFactor), 1.0, 4.5);

  const fusedMos =
    input.neuralMos !== undefined && Number.isFinite(input.neuralMos)
      ? clamp(0.6 * clamp(input.neuralMos, 1.0, 4.5) + 0.4 * eModelMos, 1.0, 4.5)
      : eModelMos;

  return { rFactor: round3(rFactor), mos: round3(fusedMos) };
}

export function selectAudioMitigation(
  mos: number,
  jitterMs: number,
  packetLossPct: number,
  concealedRatio: number
): AudioMitigationAction {
  if (mos < MOS_CRITICAL_THRESHOLD) return 'escalate_audio_degradation';
  if (packetLossPct >= LOSS_WARN_PCT || concealedRatio >= CONCEAL_WARN_RATIO) {
    return packetLossPct >= 4.0 ? 'degrade_tts_bitrate' : 'enable_fec_boost';
  }
  if (jitterMs >= JITTER_WARN_MS) return 'extend_jitter_buffer';
  if (mos < MOS_DEGRADED_THRESHOLD) return 'degrade_tts_bitrate';
  return 'healthy';
}

export function pearsonCorrelation(xs: readonly number[], ys: readonly number[]): number | null {
  if (xs.length < 3 || xs.length !== ys.length) return null;
  const n = xs.length;
  let sumX = 0;
  let sumY = 0;
  for (let i = 0; i < n; i++) {
    sumX += xs[i];
    sumY += ys[i];
  }
  const meanX = sumX / n;
  const meanY = sumY / n;
  let num = 0;
  let denX = 0;
  let denY = 0;
  for (let i = 0; i < n; i++) {
    const dx = xs[i] - meanX;
    const dy = ys[i] - meanY;
    num += dx * dy;
    denX += dx * dx;
    denY += dy * dy;
  }
  const denom = Math.sqrt(denX * denY);
  if (denom < 1e-9) return null;
  return round3(clamp(num / denom, -1, 1));
}
