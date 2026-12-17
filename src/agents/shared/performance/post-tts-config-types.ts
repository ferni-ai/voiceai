/**
 * Public configuration, metrics, and persona humanization types for Post-TTS audio processing.
 *
 * @module agents/shared/performance/post-tts-config-types
 */

export type PostTTSPresetName =
  'betterThanHuman' | 'minimal' | 'warmIntimate' | 'clearEnergetic' | 'ultraRealistic' | 'bypass';

export interface PostTTSConfig {
  sampleRate?: number;
  enableBreath?: boolean;
  breathProbability?: number;
  enableWarmth?: boolean;
  warmthAmount?: number;
  enableDeEsser?: boolean;
  enableMicroPitch?: boolean;
  pitchModulationCents?: number;
  enableSoftEdges?: boolean;
  softEdgeMs?: number;
  enableCompression?: boolean;
  compressionRatio?: number;
  compressionThresholdDb?: number;
  enablePresence?: boolean;
  presenceBoostDb?: number;
  sessionId?: string;
  personaId?: string;
  enableMetrics?: boolean;
  enableAmplitudeJitter?: boolean;
  amplitudeJitterDepth?: number;
  enablePitchDrift?: boolean;
  pitchDriftCents?: number;
  enableNoiseFloor?: boolean;
  noiseFloorDb?: number;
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

export interface PostTTSMetrics {
  totalFramesProcessed: number;
  totalProcessingTimeMs: number;
  avgProcessingTimeMs: number;
  maxProcessingTimeMs: number;
  breathsInjected: number;
  framesWithBreath: number;
  bypassedFrames: number;
}

/** Persona humanization overrides from persona.manifest.json. */
export interface PersonaHumanizationConfig {
  preset?: PostTTSPresetName;
  enableBreath?: boolean;
  breathProbability?: number;
  enableWarmth?: boolean;
  warmthAmount?: number;
  enableAmplitudeJitter?: boolean;
  amplitudeJitterDepth?: number;
  enablePitchDrift?: boolean;
  pitchDriftCents?: number;
  enableNoiseFloor?: boolean;
  noiseFloorDb?: number;
  useSolaPitch?: boolean;
  enableEmotionProsody?: boolean;
  enableAdaptivePacing?: boolean;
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
