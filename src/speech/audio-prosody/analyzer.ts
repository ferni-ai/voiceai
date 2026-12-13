/**
 * Audio Prosody Analyzer
 *
 * Main analyzer class for voice-based emotion detection.
 * Analyzes pitch, volume, speech rate, and other prosodic features
 * to detect emotional state from the user's voice.
 */

import { getCallerProsodyTracker } from './caller-prosody.js';
import { flagOn, type Env } from '../../config/env-flag.js';
import { isExperimentalEnabled } from '../../config/feature-flags.js';
import { createLogger } from '../../utils/safe-logger.js';
import type { AudioFrame } from '@livekit/rtc-node';
import type {
  ParalinguisticEvent,
  ProsodyFeatures,
  VoiceEmotionResult,
  AudioBuffer,
} from './types.js';
import { convertToFloat32, mergeBuffers, extractProsodyFeatures } from './feature-extraction.js';
// Native Rust audio utilities (zero-allocation when available)
import {
  isNativeAudioAvailable,
  convertI16ToF32,
  getOrCreateNativeProcessor,
  processNativeFrame,
  getNativeFullFeatures,
  resetNativeProcessor,
  removeNativeProcessor,
  type NativeFullProsodyFeatures,
} from './native-analyzer.js';
import {
  mapToEmotionalDimensions,
  classifyEmotion,
  calculateStressLevel,
  detectAnxietyMarkers,
  smoothFeatures,
} from './emotion-mapping.js';
import { recordProsodyAnalysisInternal } from './session-management.js';

const log = createLogger({ module: 'AudioProsodyAnalyzer' });

// ============================================================================
// AUDIO PROSODY ANALYZER
// ============================================================================

/**
 * The voice-quality values the native path writes on every reading when
 * RUST_PARALINGUISTIC_DSP is off: fixed defaults, not measured.
 */
export const NATIVE_VOICE_QUALITY = { jitter: 0.02, shimmer: 0.03, breathiness: 0.1 } as const;

/** RUST_PARALINGUISTIC_DSP (config/flags/RUST_PARALINGUISTIC_DSP.ts). */
export function rustParalinguisticDspOn(env: Env = process.env): boolean {
  return flagOn('RUST_PARALINGUISTIC_DSP', env);
}

function finiteOr(value: number | undefined, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function classifyMeasuredVoiceQuality(
  jitter: number,
  shimmer: number,
  breathiness: number,
  f0TremorDepth: number
): 'clear' | 'breathy' | 'strained' | 'trembling' {
  if (f0TremorDepth >= 0.04 || jitter >= 0.04) return 'trembling';
  if (breathiness >= 0.45) return 'breathy';
  if (shimmer >= 0.12 || jitter >= 0.02) return 'strained';
  return 'clear';
}

/**
 * Pure mapper from Rust NativeFullProsodyFeatures to JS ProsodyFeatures.
 * Flag-off stays byte-identical to main (`...NATIVE_VOICE_QUALITY`).
 * Flag-on uses measured Rust acoustic voice quality and paralinguistic events.
 */
function mapNativeFeaturesToProsody(
  native: NativeFullProsodyFeatures,
  env: Env = process.env
): ProsodyFeatures {
  const varianceToRangeRatio =
    native.pitchRange > 0 ? native.pitchVariance / native.pitchRange : 0;
  let pitchContour: 'rising' | 'falling' | 'flat' | 'dynamic' = 'flat';
  if (varianceToRangeRatio > 0.3) {
    pitchContour = 'dynamic';
  } else if (native.pitchVariance < 5) {
    pitchContour = 'flat';
  }

  const durationMinutes = native.durationMs / 60000;
  const pauseFrequency = durationMinutes > 0 ? native.pauseCount / durationMinutes : 0;
  const nonSpeakingMs = native.durationMs * (1 - native.speakingRatio);
  const pauseDuration = native.pauseCount > 0 ? nonSpeakingMs / native.pauseCount : 0;

  const base = {
    pitchMean: native.pitchMean,
    pitchVariance: native.pitchVariance,
    pitchRange: native.pitchRange,
    pitchContour,
    energyMean: native.energyMean,
    energyVariance: native.energyVariance,
    energyPeaks: Math.round(native.pauseCount / 2),
    speechRate: native.speechRate,
    pauseDuration,
    pauseFrequency,
  };

  if (!rustParalinguisticDspOn(env)) {
    return {
      ...base,
      ...NATIVE_VOICE_QUALITY,
      utteranceDuration: native.durationMs,
      speakingRatio: native.speakingRatio,
    };
  }

  const hasMeasured =
    typeof native.jitter === 'number' ||
    typeof native.shimmer === 'number' ||
    typeof native.breathiness === 'number' ||
    typeof native.hnrDb === 'number';
  const jitter = finiteOr(native.jitter, NATIVE_VOICE_QUALITY.jitter);
  const shimmer = finiteOr(native.shimmer, NATIVE_VOICE_QUALITY.shimmer);
  const breathiness = finiteOr(native.breathiness, NATIVE_VOICE_QUALITY.breathiness);
  const hnrDb = finiteOr(native.hnrDb, 15);
  const f0TremorHz = finiteOr(native.f0TremorHz, 0);
  const f0TremorDepth = finiteOr(native.f0TremorDepth, 0);
  const spectralTiltDb = finiteOr(native.spectralTiltDb, 0);
  const paralinguisticEvents: readonly ParalinguisticEvent[] = Array.isArray(
    native.paralinguisticEvents
  )
    ? native.paralinguisticEvents.map((e) => ({
        kind: e.kind,
        confidence: e.confidence,
        timestampMs: e.timestampMs,
        durationMs: e.durationMs,
      }))
    : [];

  return {
    ...base,
    jitter,
    shimmer,
    breathiness,
    voiceQuality: classifyMeasuredVoiceQuality(jitter, shimmer, breathiness, f0TremorDepth),
    hnrDb,
    f0TremorHz,
    f0TremorDepth,
    spectralTiltDb,
    paralinguisticEvents,
    measuredVoiceQuality: hasMeasured,
    utteranceDuration: native.durationMs,
    speakingRatio: native.speakingRatio,
  };
}

/**
 * Analyzes voice prosody for emotion detection
 *
 * Uses signal processing to extract emotional cues from:
 * - Pitch (F0) patterns - fast/varied for excitement, slow/flat for sadness
 * - Energy levels - loud for anger, soft for sadness
 * - Speech rate - fast for anxiety, slow for depression
 * - Voice quality - trembling for fear, harsh for anger
 */
export class AudioProsodyAnalyzer {
  private buffers: AudioBuffer[] = [];
  private readonly maxBufferMs = 5000; // Keep last 5 seconds
  private readonly minSamplesForAnalysis = 4410; // ~100ms at 44.1kHz

  // Baseline calibration (personalized over time)
  private baselinePitch = 150; // Hz (average human)
  private baselineEnergy = -20; // dB
  private baselineRate = 4; // syllables/sec
  private calibrated = false;

  // Feature history for smoothing
  private featureHistory: ProsodyFeatures[] = [];
  private readonly historySize = 5;

  // Session ID for metrics tracking
  private sessionId: string | null = null;

  // Native Rust processor state
  private useNativeProcessor = false;
  private nativeChecked = false;
  private lastFrameTimestamp = 0;

  constructor(sessionId?: string) {
    this.sessionId = sessionId ?? null;
    log.debug({ sessionId }, 'AudioProsodyAnalyzer initialized');
  }

  /**
   * The native processor is created on the first frame, at that frame's
   * sample rate: it used to be created up front at a fixed 16 kHz, which is
   * wrong for any other input rate. USE_NATIVE_AUDIO=false keeps it off (the
   * streaming analyzer in audio-processor.ts already honoured that switch;
   * this batch analyzer did not).
   */
  private ensureNativeProcessor(sampleRate: number): void {
    if (this.nativeChecked || !this.sessionId) return;
    this.nativeChecked = true;
    if (!isExperimentalEnabled('nativeAudioProcessing') || !isNativeAudioAvailable()) return;
    this.useNativeProcessor = getOrCreateNativeProcessor(this.sessionId, sampleRate);
    if (this.useNativeProcessor) {
      log.debug({ sessionId: this.sessionId, sampleRate }, '🦀 AudioProsodyAnalyzer using Rust acceleration');
    }
  }

  /**
   * Set session ID for metrics tracking
   */
  setSessionId(sessionId: string): void {
    this.sessionId = sessionId;
  }

  /**
   * Process an audio frame from LiveKit
   */
  processAudioFrame(frame: AudioFrame): void {
    if (!frame.data || frame.data.length === 0) return;

    try {
      const now = Date.now();
      this.ensureNativeProcessor(frame.sampleRate);

      // If using native Rust processor, feed it directly with Int16 (zero-copy)
      if (this.useNativeProcessor && this.sessionId) {
        const reading = processNativeFrame(this.sessionId, frame.data as unknown as Int16Array, now);
        if (reading) getCallerProsodyTracker(this.sessionId).addFrame(reading, now);
        this.lastFrameTimestamp = now;
      }

      // Also maintain JS buffers for fallback and additional analysis
      // Convert to Float32Array - use native Rust when available (zero-allocation)
      const samples = this.useNativeProcessor
        ? convertI16ToF32(frame.data as unknown as Int16Array)
        : convertToFloat32(frame.data);

      this.buffers.push({
        samples,
        sampleRate: frame.sampleRate,
        channels: frame.channels,
        timestamp: now,
      });

      // Trim old buffers
      const cutoff = now - this.maxBufferMs;
      this.buffers = this.buffers.filter((b) => b.timestamp >= cutoff);
    } catch (error) {
      // Gracefully handle malformed audio data
      log.warn({ error: String(error) }, 'Failed to process audio frame');
    }
  }

  /**
   * Process raw audio samples
   */
  processSamples(samples: Float32Array, sampleRate: number): void {
    try {
      if (!samples || samples.length === 0) return;

      this.buffers.push({
        samples,
        sampleRate,
        channels: 1,
        timestamp: Date.now(),
      });

      // Trim old buffers
      const cutoff = Date.now() - this.maxBufferMs;
      this.buffers = this.buffers.filter((b) => b.timestamp >= cutoff);
    } catch (error) {
      log.warn({ error: String(error) }, 'Failed to process audio samples');
    }
  }

  /**
   * Analyze accumulated audio and detect emotion
   */
  analyze(): VoiceEmotionResult | null {
    const startTime = Date.now();

    // Need enough audio to analyze
    const totalSamples = this.buffers.reduce((sum, b) => sum + b.samples.length, 0);
    if (totalSamples < this.minSamplesForAnalysis) {
      return null;
    }

    // Try to get prosody features from native Rust processor first (10-50x faster)
    let prosody: ProsodyFeatures;

    if (this.useNativeProcessor && this.sessionId) {
      const nativeFeatures = getNativeFullFeatures(this.sessionId);
      if (nativeFeatures) {
        prosody = this.mapNativeToJsFeatures(nativeFeatures);
        log.debug({ sessionId: this.sessionId }, '🦀 Using Rust prosody analysis');
      } else {
        // Fall back to JS extraction
        const merged = mergeBuffers(this.buffers);
        if (!merged) return null;
        prosody = extractProsodyFeatures(merged.samples, merged.sampleRate);
      }
    } else {
      // JS-only path
      const merged = mergeBuffers(this.buffers);
      if (!merged) return null;
      prosody = extractProsodyFeatures(merged.samples, merged.sampleRate);
    }

    // Auto-calibrate baseline on first good sample
    if (!this.calibrated && prosody.pitchMean > 50) {
      this.calibrateBaseline(prosody);
    }

    // Smooth features with history
    this.featureHistory.push(prosody);
    if (this.featureHistory.length > this.historySize) {
      this.featureHistory.shift();
    }
    const smoothed = smoothFeatures(this.featureHistory);

    // Map to emotional dimensions
    const dimensions = mapToEmotionalDimensions(
      smoothed,
      { pitch: this.baselinePitch, energy: this.baselineEnergy, rate: this.baselineRate },
      this.calibrated
    );

    // Classify emotion
    const emotion = classifyEmotion(dimensions, smoothed);

    // Detect stress indicators
    const stressLevel = calculateStressLevel(smoothed, dimensions);
    const anxietyMarkers = detectAnxietyMarkers(smoothed);

    const result: VoiceEmotionResult = {
      primary: emotion.emotion,
      confidence: emotion.confidence,
      valence: dimensions.valence,
      arousal: dimensions.arousal,
      dominance: dimensions.dominance,
      stressLevel,
      anxietyMarkers,
      prosody: smoothed,
      sampleCount: totalSamples,
      processingTimeMs: Date.now() - startTime,
    };

    // Record metrics if this analyzer has a session ID
    if (this.sessionId) {
      recordProsodyAnalysisInternal(this.sessionId, result);
    }

    return result;
  }

  /**
   * Clear buffers (call after analysis or on new utterance)
   */
  clearBuffers(): void {
    this.buffers = [];
  }

  /**
   * Reset analyzer state
   */
  reset(): void {
    this.buffers = [];
    this.featureHistory = [];
    this.calibrated = false;
    this.lastFrameTimestamp = 0;

    // Also reset native Rust processor
    if (this.useNativeProcessor && this.sessionId) {
      resetNativeProcessor(this.sessionId);
    }
  }

  /**
   * The call is over. reset() keeps the native processor registered (by session
   * id, in Rust, outside the JS heap), so ending calls with it alone kept every
   * call's processor, ~1.7 MB of RSS each, for the worker's life.
   */
  dispose(): void {
    this.reset();
    if (this.useNativeProcessor && this.sessionId) removeNativeProcessor(this.sessionId);
    this.useNativeProcessor = false;
  }

  // ============================================================================
  // PRIVATE METHODS
  // ============================================================================

  private calibrateBaseline(prosody: ProsodyFeatures): void {
    this.baselinePitch = prosody.pitchMean;
    this.baselineEnergy = prosody.energyMean;
    this.baselineRate = prosody.speechRate;
    this.calibrated = true;
    log.debug(
      {
        pitch: this.baselinePitch.toFixed(1),
        energy: this.baselineEnergy.toFixed(1),
        rate: this.baselineRate.toFixed(1),
      },
      'Baseline calibrated'
    );
  }

  /**
   * Map native Rust prosody features to JS ProsodyFeatures interface.
   * Uses real Rust paralinguistic DSP when RUST_PARALINGUISTIC_DSP=on,
   * otherwise preserves byte-identical NATIVE_VOICE_QUALITY defaults.
   */
  mapNativeToJsFeatures(
    native: NativeFullProsodyFeatures,
    env: Env = process.env
  ): ProsodyFeatures {
    return mapNativeFeaturesToProsody(native, env);
  }
}

export default AudioProsodyAnalyzer;
