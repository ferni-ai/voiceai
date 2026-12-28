/**
 * RUST_PARALINGUISTIC_DSP Flag & Native Voice-Quality Mapping Tests
 *
 * Verifies:
 * - Flag is off by default and flag-off output stays byte-identical (`NATIVE_VOICE_QUALITY`).
 * - Flag-on output surfaces real non-constant acoustic variance (jitter, shimmer, HNR,
 *   F0 tremor, breathiness, spectral tilt, paralinguistic events) instead of fixed constants.
 * - backgroundVoiceEmotion holds placeholders when flag is off, and uses measured quality when on.
 */
import { describe, expect, it } from 'vitest';
import { backgroundVoiceEmotion } from '../../../agents/multi-agent/background-voice-emotion.js';
import {
  AudioProsodyAnalyzer,
  NATIVE_VOICE_QUALITY,
  rustParalinguisticDspOn,
  type NativeFullProsodyFeatures,
  type ProsodyFeatures,
  type VoiceEmotionResult,
} from '../index.js';

const analyzer = new AudioProsodyAnalyzer('test-rust-dsp');
const mapNative = (
  native: NativeFullProsodyFeatures,
  env: Record<string, string | undefined>
): ProsodyFeatures => analyzer.mapNativeToJsFeatures(native, env);

const CLEAN_NATIVE: NativeFullProsodyFeatures = {
  pitchMean: 165,
  pitchVariance: 8,
  pitchRange: 30,
  energyMean: -20,
  energyVariance: 2,
  speechRate: 3.6,
  durationMs: 2400,
  speakingRatio: 0.85,
  pauseCount: 2,
  jitter: 0.002,
  shimmer: 0.015,
  hnrDb: 24.5,
  f0TremorHz: 0,
  f0TremorDepth: 0.004,
  breathiness: 0.05,
  spectralTiltDb: 11.2,
  paralinguisticEvents: [],
};

const TREMBLING_BREATHY_NATIVE: NativeFullProsodyFeatures = {
  ...CLEAN_NATIVE,
  pitchVariance: 22,
  pitchRange: 75,
  jitter: 0.075,
  shimmer: 0.19,
  hnrDb: 6.2,
  f0TremorHz: 5.4,
  f0TremorDepth: 0.085,
  breathiness: 0.62,
  spectralTiltDb: -4.8,
  paralinguisticEvents: [
    { kind: 'sigh', confidence: 0.78, timestampMs: 1200, durationMs: 420 },
    { kind: 'voice_crack_or_sob', confidence: 0.82, timestampMs: 2100, durationMs: 260 },
  ],
};

describe('RUST_PARALINGUISTIC_DSP native prosody mapping', () => {
  it('is off by default and turns on explicitly', () => {
    expect(rustParalinguisticDspOn({})).toBe(false);
    expect(rustParalinguisticDspOn({ RUST_PARALINGUISTIC_DSP: 'off' })).toBe(false);
    expect(rustParalinguisticDspOn({ RUST_PARALINGUISTIC_DSP: 'on' })).toBe(true);
  });

  it('flag off: stays byte-identical with constant NATIVE_VOICE_QUALITY defaults', () => {
    const cleanOff = mapNative(CLEAN_NATIVE, {});
    const roughOff = mapNative(TREMBLING_BREATHY_NATIVE, {});

    expect(cleanOff.jitter).toBe(NATIVE_VOICE_QUALITY.jitter);
    expect(cleanOff.shimmer).toBe(NATIVE_VOICE_QUALITY.shimmer);
    expect(cleanOff.breathiness).toBe(NATIVE_VOICE_QUALITY.breathiness);
    expect(roughOff.jitter).toBe(NATIVE_VOICE_QUALITY.jitter);
    expect(roughOff.shimmer).toBe(NATIVE_VOICE_QUALITY.shimmer);
    expect(roughOff.breathiness).toBe(NATIVE_VOICE_QUALITY.breathiness);
    expect(cleanOff.measuredVoiceQuality).toBeUndefined();
    expect(roughOff.paralinguisticEvents).toBeUndefined();
  });

  it('flag on: produces real non-constant acoustic variance across clean vs strained voices', () => {
    const env = { RUST_PARALINGUISTIC_DSP: 'on' };
    const cleanOn = mapNative(CLEAN_NATIVE, env);
    const roughOn = mapNative(TREMBLING_BREATHY_NATIVE, env);

    expect(cleanOn.measuredVoiceQuality).toBe(true);
    expect(roughOn.measuredVoiceQuality).toBe(true);

    // Must not collapse to constant NATIVE_VOICE_QUALITY placeholders
    expect(cleanOn.jitter).not.toBe(NATIVE_VOICE_QUALITY.jitter);
    expect(roughOn.jitter).toBeGreaterThan(cleanOn.jitter + 0.05);
    expect(roughOn.shimmer).toBeGreaterThan(cleanOn.shimmer + 0.1);
    expect(roughOn.breathiness).toBeGreaterThan(cleanOn.breathiness + 0.4);
    expect(roughOn.hnrDb!).toBeLessThan(cleanOn.hnrDb! - 10);
    expect(roughOn.f0TremorHz).toBeCloseTo(5.4, 1);
    expect(roughOn.f0TremorDepth!).toBeGreaterThan(0.05);
    expect(roughOn.spectralTiltDb!).toBeLessThan(cleanOn.spectralTiltDb! - 10);
    expect(cleanOn.voiceQuality).toBe('clear');
    expect(roughOn.voiceQuality).toBe('trembling');
    expect(roughOn.paralinguisticEvents?.map((e) => e.kind)).toEqual([
      'sigh',
      'voice_crack_or_sob',
    ]);
  });

  it('backgroundVoiceEmotion uses measured voice quality only when flag is on', () => {
    const envOn = { RUST_PARALINGUISTIC_DSP: 'on' };
    const baseResult = (prosody: ProsodyFeatures): VoiceEmotionResult => ({
      primary: 'neutral',
      confidence: 0.8,
      valence: 0,
      arousal: 0.2,
      dominance: 0,
      stressLevel: 0.2,
      anxietyMarkers: false,
      prosody,
      sampleCount: 16000,
      processingTimeMs: 4,
    });

    // Isolate voice-quality difference (identical pitch/energy/rhythm, differing only in jitter/shimmer/breathiness)
    const roughQualityOnly = mapNative(
      {
        ...TREMBLING_BREATHY_NATIVE,
        pitchVariance: CLEAN_NATIVE.pitchVariance,
        pitchRange: CLEAN_NATIVE.pitchRange,
      },
      envOn
    );
    const cleanMeasured = mapNative(CLEAN_NATIVE, envOn);

    // Flag off: jitter/shimmer/breathiness differences are held constant
    const offRough = backgroundVoiceEmotion(baseResult(roughQualityOnly), {});
    const offClean = backgroundVoiceEmotion(baseResult(cleanMeasured), {});
    expect(offRough?.stressLevel).toBeCloseTo(offClean!.stressLevel, 5);

    // Flag on: measured trembling/shimmer raises stress and triggers anxiety markers
    const onRough = backgroundVoiceEmotion(baseResult(roughQualityOnly), envOn);
    const onClean = backgroundVoiceEmotion(baseResult(cleanMeasured), envOn);
    expect(onRough!.stressLevel).toBeGreaterThan(onClean!.stressLevel + 0.1);
    expect(onRough!.anxietyMarkers).toBe(true);
  });
});
