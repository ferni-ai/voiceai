// Pure objective PCM audio-clarity analyzer for synthetic voice canary tracks.
// Detects silent TTS, clipping distortion, low voiced density, DC bias, and dropout streaks.

const INT16_FULL_SCALE = 32768;
const CLIP_SAMPLE_THRESHOLD = 32760;
const MIN_DBFS = -100;
const DEFAULT_SAMPLE_RATE = 24000;
const DEFAULT_FRAME_MS = 20;
const VOICED_FRAME_RMS_DBFS = -45;
const DROPOUT_FRAME_RMS_DBFS = -72;

function toInt16Samples(pcm) {
  if (pcm instanceof Int16Array) return pcm;
  if (Buffer.isBuffer(pcm)) {
    const count = Math.floor(pcm.byteLength / 2);
    const out = new Int16Array(count);
    for (let i = 0; i < count; i += 1) out[i] = pcm.readInt16LE(i * 2);
    return out;
  }
  if (Array.isArray(pcm)) return Int16Array.from(pcm);
  throw new TypeError('PCM input must be a Buffer, Int16Array, or number[]');
}

function linearToDbfs(rmsNormalized) {
  if (!Number.isFinite(rmsNormalized) || rmsNormalized <= 0) return MIN_DBFS;
  return Math.max(MIN_DBFS, 20 * Math.log10(rmsNormalized));
}

function round(value, digits = 4) {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function analyzeFrames(samples, samplesPerFrame) {
  const frameCount = Math.floor(samples.length / samplesPerFrame);
  const frames = [];
  let voicedFrames = 0;
  let allZeroFrames = 0;
  let firstVoicedIdx = -1;
  let lastVoicedIdx = -1;

  for (let f = 0; f < frameCount; f += 1) {
    const offset = f * samplesPerFrame;
    let frameSumSq = 0;
    let hasNonZero = false;
    for (let i = 0; i < samplesPerFrame; i += 1) {
      const s = samples[offset + i];
      if (s !== 0) hasNonZero = true;
      frameSumSq += s * s;
    }
    const rmsNorm = Math.sqrt(frameSumSq / samplesPerFrame) / INT16_FULL_SCALE;
    const dbfs = linearToDbfs(rmsNorm);
    frames.push({ rmsNorm, dbfs, allZero: !hasNonZero });
    if (!hasNonZero) allZeroFrames += 1;
    if (dbfs >= VOICED_FRAME_RMS_DBFS) {
      voicedFrames += 1;
      if (firstVoicedIdx === -1) firstVoicedIdx = f;
      lastVoicedIdx = f;
    }
  }

  let maxDropoutStreakFrames = 0;
  let streak = 0;
  let internalDropoutFrames = 0;
  if (firstVoicedIdx !== -1 && lastVoicedIdx > firstVoicedIdx) {
    for (let f = firstVoicedIdx; f <= lastVoicedIdx; f += 1) {
      if (frames[f].allZero || frames[f].dbfs <= DROPOUT_FRAME_RMS_DBFS) {
        streak += 1;
        internalDropoutFrames += 1;
        if (streak > maxDropoutStreakFrames) maxDropoutStreakFrames = streak;
      } else {
        streak = 0;
      }
    }
  }

  let voicedSumSq = 0;
  let quietSumSq = 0;
  let quietCount = 0;
  for (const frame of frames) {
    if (frame.dbfs >= VOICED_FRAME_RMS_DBFS) voicedSumSq += frame.rmsNorm * frame.rmsNorm;
    else if (!frame.allZero) {
      quietSumSq += frame.rmsNorm * frame.rmsNorm;
      quietCount += 1;
    }
  }
  const voicedRms = voicedFrames > 0 ? Math.sqrt(voicedSumSq / voicedFrames) : 0;
  const noiseRms = quietCount > 0 ? Math.sqrt(quietSumSq / quietCount) : 1 / INT16_FULL_SCALE;
  const estimatedSnrDb =
    voicedRms > 0
      ? round(Math.max(0, 20 * Math.log10(voicedRms / Math.max(noiseRms, 1e-6))), 2)
      : 0;

  return {
    frameCount,
    voicedFrames,
    voicedRatio: frameCount > 0 ? round(voicedFrames / frameCount, 4) : 0,
    allZeroFrames,
    internalDropoutFrames,
    maxDropoutStreakFrames,
    estimatedSnrDb,
  };
}

/** Analyze mono s16le PCM samples and return objective audio-clarity metrics. */
export function analyzePcmClarity(pcm, options = {}) {
  const sampleRate = options.sampleRate ?? DEFAULT_SAMPLE_RATE;
  const frameMs = options.frameMs ?? DEFAULT_FRAME_MS;
  const samples = toInt16Samples(pcm);
  const sampleCount = samples.length;

  if (sampleCount === 0) {
    return {
      sampleRate,
      sampleCount: 0,
      durationMs: 0,
      rmsDbfs: MIN_DBFS,
      peakAbs: 0,
      peakDbfs: MIN_DBFS,
      clippingSamples: 0,
      clippingRatio: 0,
      dcOffset: 0,
      frameCount: 0,
      voicedFrames: 0,
      voicedRatio: 0,
      allZeroFrames: 0,
      internalDropoutFrames: 0,
      maxDropoutStreakFrames: 0,
      estimatedSnrDb: 0,
    };
  }

  let sum = 0;
  let sumSq = 0;
  let peakAbs = 0;
  let clippingSamples = 0;
  for (let i = 0; i < sampleCount; i += 1) {
    const s = samples[i];
    const abs = Math.abs(s);
    sum += s;
    sumSq += s * s;
    if (abs > peakAbs) peakAbs = abs;
    if (abs >= CLIP_SAMPLE_THRESHOLD) clippingSamples += 1;
  }

  const rmsNorm = Math.sqrt(sumSq / sampleCount) / INT16_FULL_SCALE;
  const samplesPerFrame = Math.max(1, Math.round((sampleRate * frameMs) / 1000));
  return {
    sampleRate,
    sampleCount,
    durationMs: Math.round((sampleCount / sampleRate) * 1000),
    rmsDbfs: round(linearToDbfs(rmsNorm), 2),
    peakAbs,
    peakDbfs: round(linearToDbfs(peakAbs / INT16_FULL_SCALE), 2),
    clippingSamples,
    clippingRatio: round(clippingSamples / sampleCount, 6),
    dcOffset: round(Math.abs(sum / sampleCount) / INT16_FULL_SCALE, 6),
    ...analyzeFrames(samples, samplesPerFrame),
  };
}

/** Evaluate computed audio-clarity metrics against blocking canary thresholds. */
export function evaluateAudioClarity(metrics, thresholds) {
  const codes = [];
  if (!metrics || metrics.sampleCount === 0) return { ok: false, codes: ['EMPTY_AUDIO'] };
  if (metrics.rmsDbfs < thresholds.minOutputRmsDbfs) codes.push('SILENT_OUTPUT');
  if (metrics.clippingRatio > thresholds.maxClippingRatio) codes.push('CLIPPING_EXCEEDED');
  if (metrics.voicedRatio < thresholds.minVoicedRatio) codes.push('LOW_VOICED_RATIO');
  if (typeof thresholds.maxDcOffset === 'number' && metrics.dcOffset > thresholds.maxDcOffset) {
    codes.push('DC_OFFSET_EXCEEDED');
  }
  if (
    typeof thresholds.maxDropoutStreakFrames === 'number' &&
    metrics.maxDropoutStreakFrames > thresholds.maxDropoutStreakFrames
  ) {
    codes.push('DROPOUT_STREAK_EXCEEDED');
  }
  return { ok: codes.length === 0, codes };
}

/** Check whether a single Int16 PCM frame carries active speech energy. */
export function isVoicedFrame(pcm, thresholdDbfs = VOICED_FRAME_RMS_DBFS) {
  const samples = toInt16Samples(pcm);
  if (samples.length === 0) return false;
  let sumSq = 0;
  for (let i = 0; i < samples.length; i += 1) sumSq += samples[i] * samples[i];
  return linearToDbfs(Math.sqrt(sumSq / samples.length) / INT16_FULL_SCALE) >= thresholdDbfs;
}
