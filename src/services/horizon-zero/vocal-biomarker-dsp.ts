/**
 * Horizon-Zero H1: Zero-Wearable PCM Vocal Biomarker DSP Engine
 *
 * Extracts acoustic fatigue and vocal-strain features directly from mono
 * normalized PCM samples without requiring external wearables:
 *   - Frame-level autocorrelation F0 tracking (75–350 Hz)
 *   - Cycle-to-cycle pitch micro-jitter (%)
 *   - Frame-to-frame RMS amplitude shimmer (%)
 *   - Boersma Harmonic-to-Noise Ratio: HNR_dB = 10 * log10(r_max / (1 - r_max))
 *   - Silence/pause frame ratio
 *
 * Strictly a non-diagnostic acoustic wellness indicator; never produces medical
 * claims and fails safely to `insufficient_signal` on silence or unvoiced noise.
 *
 * Pure L3 domain module: zero Firestore, vendor SDK, or env-flag imports.
 * @module services/horizon-zero/vocal-biomarker-dsp
 */

export interface VocalBiomarkerBaseline {
  readonly f0Hz: number;
  readonly jitterPct: number;
  readonly shimmerPct: number;
  readonly hnrDb: number;
}

export interface VocalBiomarkerInput {
  readonly sampleRateHz: number;
  readonly pcmSamples: readonly number[];
  readonly baseline?: VocalBiomarkerBaseline;
}

type VocalLoadTier = 'rested_steady' | 'elevated_load' | 'fatigued_strain' | 'insufficient_signal';

interface VocalBiomarkerReport {
  readonly voicedFrameCount: number;
  readonly totalFrameCount: number;
  readonly insufficientVoicedAudio: boolean;
  readonly f0Hz: number;
  readonly jitterPct: number;
  readonly shimmerPct: number;
  readonly hnrDb: number;
  readonly pauseRatio: number;
  readonly acousticStrainIndex01: number;
  readonly estimatedSleepDebtDeltaHours: number;
  readonly loadTier: VocalLoadTier;
}

const DEFAULT_BASELINE: VocalBiomarkerBaseline = {
  f0Hz: 150,
  jitterPct: 0.6,
  shimmerPct: 2.5,
  hnrDb: 18,
};

const clamp = (v: number, lo: number, hi: number): number =>
  Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : lo;
const round3 = (v: number): number => Math.round(v * 1000) / 1000;

interface FrameMeasure {
  readonly rms: number;
  readonly periodSec: number;
  readonly hnrDb: number;
}

function analyzeFrame(
  samples: readonly number[],
  start: number,
  frameLen: number,
  minLag: number,
  maxLag: number,
  sampleRateHz: number
): FrameMeasure | null {
  let energy = 0;
  let winSum = 0;
  for (let i = 0; i < frameLen; i += 1) {
    const s = samples[start + i] ?? 0;
    const w = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (frameLen - 1)));
    energy += w * s * s;
    winSum += w;
  }
  const rms = Math.sqrt(energy / Math.max(1, winSum));
  if (rms < 0.015) return null;

  const corr: number[] = [];
  let maxR = 0;
  for (let lag = minLag; lag <= maxLag; lag += 1) {
    let cross = 0;
    let eA = 0;
    let eB = 0;
    const limit = frameLen - lag;
    for (let i = 0; i < limit; i += 1) {
      const a = samples[start + i] ?? 0;
      const b = samples[start + i + lag] ?? 0;
      cross += a * b;
      eA += a * a;
      eB += b * b;
    }
    const denom = Math.sqrt(eA * eB);
    const r = denom > 1e-9 ? cross / denom : 0;
    corr.push(r);
    if (r > maxR) maxR = r;
  }

  if (maxR < 0.45) return null;
  // First-peak selection prevents octave-halving (2T subharmonic) errors
  let bestLag = minLag;
  let bestR = maxR;
  const peakFloor = maxR * 0.96;
  for (let idx = 1; idx < corr.length - 1; idx += 1) {
    const c = corr[idx] ?? 0;
    if (c >= peakFloor && c >= (corr[idx - 1] ?? 0) && c >= (corr[idx + 1] ?? 0)) {
      bestLag = minLag + idx;
      bestR = c;
      break;
    }
  }
  const clampedR = Math.min(0.9995, bestR);
  const hnrDb = 10 * Math.log10(clampedR / Math.max(1e-4, 1 - clampedR));
  return { rms, periodSec: bestLag / sampleRateHz, hnrDb };
}

/**
 * Extracts vocal biomarkers (F0, jitter, shimmer, HNR, pause ratio) directly
 * from mono normalized PCM samples against a personal baseline.
 */
export function extractVocalBiomarkers(input: VocalBiomarkerInput): VocalBiomarkerReport {
  const fs = clamp(Math.round(input.sampleRateHz), 8000, 48000);
  const samples = input.pcmSamples;
  const baseline = input.baseline ?? DEFAULT_BASELINE;
  const frameLen = Math.max(200, Math.round(fs * 0.03));
  const hopLen = Math.max(100, Math.round(frameLen / 2));
  const minLag = Math.max(8, Math.floor(fs / 350));
  const maxLag = Math.min(Math.floor(frameLen / 2), Math.ceil(fs / 75));

  const voiced: FrameMeasure[] = [];
  let totalFrames = 0;
  let silentFrames = 0;

  for (let pos = 0; pos + frameLen <= samples.length; pos += hopLen) {
    totalFrames += 1;
    let sq = 0;
    for (let i = 0; i < frameLen; i += 1) {
      const s = samples[pos + i] ?? 0;
      sq += s * s;
    }
    if (Math.sqrt(sq / frameLen) < 0.015) {
      silentFrames += 1;
      continue;
    }
    const m = analyzeFrame(samples, pos, frameLen, minLag, maxLag, fs);
    if (m) voiced.push(m);
  }

  const pauseRatio = totalFrames > 0 ? silentFrames / totalFrames : 1;
  if (voiced.length < 4) {
    return {
      voicedFrameCount: voiced.length,
      totalFrameCount: totalFrames,
      insufficientVoicedAudio: true,
      f0Hz: 0,
      jitterPct: 0,
      shimmerPct: 0,
      hnrDb: 0,
      pauseRatio: round3(pauseRatio),
      acousticStrainIndex01: 0,
      estimatedSleepDebtDeltaHours: 0,
      loadTier: 'insufficient_signal',
    };
  }

  let periodSum = 0;
  let rmsSum = 0;
  let hnrSum = 0;
  let jitterDiffSum = 0;
  let shimmerDiffSum = 0;

  for (let i = 0; i < voiced.length; i += 1) {
    const cur = voiced[i];
    if (!cur) continue;
    periodSum += cur.periodSec;
    rmsSum += cur.rms;
    hnrSum += cur.hnrDb;
    if (i > 0) {
      const prev = voiced[i - 1];
      if (prev) {
        jitterDiffSum += Math.abs(cur.periodSec - prev.periodSec);
        shimmerDiffSum += Math.abs(cur.rms - prev.rms);
      }
    }
  }

  const meanPeriod = periodSum / voiced.length;
  const meanRms = rmsSum / voiced.length;
  const f0Hz = meanPeriod > 1e-6 ? 1 / meanPeriod : 0;
  const jitterPct = (100 * (jitterDiffSum / (voiced.length - 1))) / Math.max(1e-6, meanPeriod);
  const shimmerPct = (100 * (shimmerDiffSum / (voiced.length - 1))) / Math.max(1e-6, meanRms);
  const hnrDb = hnrSum / voiced.length;

  const jitterExcess = clamp((jitterPct - baseline.jitterPct) / 4.0, 0, 1);
  const shimmerExcess = clamp((shimmerPct - baseline.shimmerPct) / 12.0, 0, 1);
  const hnrDrop = clamp((baseline.hnrDb - hnrDb) / 12.0, 0, 1);
  const strain = clamp(0.35 * jitterExcess + 0.3 * shimmerExcess + 0.35 * hnrDrop, 0, 1);
  const sleepDebtDelta = round3(strain * 4.5);

  const loadTier: VocalLoadTier =
    strain >= 0.45 ? 'fatigued_strain' : strain >= 0.2 ? 'elevated_load' : 'rested_steady';

  return {
    voicedFrameCount: voiced.length,
    totalFrameCount: totalFrames,
    insufficientVoicedAudio: false,
    f0Hz: round3(f0Hz),
    jitterPct: round3(jitterPct),
    shimmerPct: round3(shimmerPct),
    hnrDb: round3(hnrDb),
    pauseRatio: round3(pauseRatio),
    acousticStrainIndex01: round3(strain),
    estimatedSleepDebtDeltaHours: sleepDebtDelta,
    loadTier,
  };
}
