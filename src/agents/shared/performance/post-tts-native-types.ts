/**
 * Native Rust NAPI binding type definitions for Post-TTS audio processing.
 *
 * @module agents/shared/performance/post-tts-native-types
 */

export interface PostTtsEnhancementConfig {
  sampleRate: number;
  enableBreath: boolean;
  enableWarmth: boolean;
  enableMicroPitch: boolean;
  enableSoftEdges: boolean;
  enableCompression: boolean;
  enablePresence: boolean;
  breathProbability: number;
  warmthAmount: number;
  pitchModulationCents: number;
  softEdgeMs: number;
  compressionRatio: number;
  compressionThresholdDb: number;
  presenceBoostDb: number;
}

/** Matches NativePostTtsConfig from Rust NAPI bindings. */
export interface NativePostTtsConfig {
  sampleRate?: number;
  enableWarmth?: boolean;
  warmthFreq?: number;
  warmthGainDb?: number;
  enablePresence?: boolean;
  presenceFreq?: number;
  presenceGainDb?: number;
  enableCompression?: boolean;
  compThresholdDb?: number;
  compRatio?: number;
  compAttackMs?: number;
  compReleaseMs?: number;
  enableDeesser?: boolean;
  deesserFreq?: number;
  deesserThresholdDb?: number;
  enableSplitbandDeesser?: boolean;
  splitbandCrossoverFreq?: number;
  splitbandThresholdDb?: number;
  splitbandRatio?: number;
  enableLimiter?: boolean;
  limiterThresholdDb?: number;
  enableCrossfade?: boolean;
  crossfadeMs?: number;
  softAttackMs?: number;
  softReleaseMs?: number;
  enableBreath?: boolean;
  breathProbability?: number;
  enableMicroPitch?: boolean;
  microPitchCents?: number;
  enableNoiseFloor?: boolean;
  noiseFloorDb?: number;
  enableAmplitudeJitter?: boolean;
  amplitudeJitterDepth?: number;
  enablePitchDrift?: boolean;
  pitchDriftCents?: number;
  useSolaPitch?: boolean;
  enableEmotionProsody?: boolean;
  emotion?: number;
  enableAdaptivePacing?: boolean;
  contentComplexity?: number;
  enableVocalFry?: boolean;
  vocalFryDepth?: number;
  vocalFryDurationMs?: number;
  enableLipSmacks?: boolean;
  lipSmackProbability?: number;
  enableTempoVariation?: boolean;
  tempoVariationDepth?: number;
  enableOnsetSoftening?: boolean;
  enableJitter?: boolean;
  jitterAmount?: number;
  enableShimmer?: boolean;
  shimmerAmount?: number;
  enableHnrModulation?: boolean;
  hnrBreathiness?: number;
  enableSubglottalResonance?: boolean;
  subglottalStrength?: number;
  enableSmileFormants?: boolean;
  smileAmount?: number;
  enableGlottalization?: boolean;
  glottalizationStrength?: number;
  enableHesitationSounds?: boolean;
  hesitationProbability?: number;
  enableLombardEffect?: boolean;
  enableRegisterTransitions?: boolean;
  targetRegister?: number;
  enablePharyngealConstriction?: boolean;
  pharyngealAmount?: number;
}

interface NativeProcessingStats {
  frameNumber: number;
  crossfadeApplied: boolean;
  softAttackApplied: boolean;
  softReleaseApplied: boolean;
  warmthApplied: boolean;
  presenceApplied: boolean;
  compressionReductionDb: number;
  deesserReductionDb: number;
  limiterReductionDb: number;
}

interface NativePostTTSProcessorClass {
  new (config?: NativePostTtsConfig): NativePostTTSProcessorInstance;
  withDefaults: () => NativePostTTSProcessorInstance;
}

export interface NativePostTTSProcessorInstance {
  processFrame: (samples: Float32Array, isLastFrame: boolean) => NativeProcessingStats;
  startUtterance: () => void;
  reset: () => void;
  frameCount: () => number;
}

interface PostTtsEnhancementResult {
  breathsInjected: number;
  edgesSoftened: number;
  warmthApplied: boolean;
  pitchModApplied: boolean;
  compressionApplied: boolean;
  presenceApplied: boolean;
}

export interface RustAudioModule {
  NativePostTtsProcessor: NativePostTTSProcessorClass;
  enhanceTtsAudioInplace: (samples: Float32Array, config: PostTtsEnhancementConfig) => Float32Array;
  enhanceTtsAudio: (
    samples: Float32Array,
    config: PostTtsEnhancementConfig
  ) => PostTtsEnhancementResult;
  applySoftAttack: (samples: Float32Array, attackMs: number, sampleRate: number) => Float32Array;
  applySoftRelease: (samples: Float32Array, releaseMs: number, sampleRate: number) => Float32Array;
  applyWarmth: (samples: Float32Array, sampleRate: number, amount: number) => Float32Array;
  applyPresence: (samples: Float32Array, sampleRate: number, boostDb: number) => Float32Array;
  applyCompression: (
    samples: Float32Array,
    sampleRate: number,
    thresholdDb: number,
    ratio: number
  ) => Float32Array;
  getDefaultPostTtsConfig: () => PostTtsEnhancementConfig;
}
