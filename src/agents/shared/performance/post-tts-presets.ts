/**
 * Default Post-TTS configuration, scenario presets, and persona config builder.
 *
 * @module agents/shared/performance/post-tts-presets
 */

import { createLogger } from '../../../utils/safe-logger.js';
import type {
  PersonaHumanizationConfig,
  PostTTSConfig,
  PostTTSPresetName,
} from './post-tts-config-types.js';

const log = createLogger({ module: 'PostTTSTransform' });

const HUMANIZATION_DEFAULTS = {
  enableAmplitudeJitter: false,
  amplitudeJitterDepth: 0.01,
  enablePitchDrift: false,
  pitchDriftCents: 3,
  enableNoiseFloor: false,
  noiseFloorDb: -60,
  useSolaPitch: false,
  enableEmotionProsody: false,
  emotion: 0,
  contentComplexity: 0.5,
  enableMicroPitch: false,
  pitchModulationCents: 5,
  enableAdaptivePacing: false,
  enableVocalFry: false,
  vocalFryDepth: 0.3,
  vocalFryDurationMs: 150,
  enableLipSmacks: false,
  lipSmackProbability: 0.2,
  enableTempoVariation: false,
  tempoVariationDepth: 0.02,
  enableOnsetSoftening: false,
  enableJitter: false,
  jitterAmount: 0.01,
  enableShimmer: false,
  shimmerAmount: 0.03,
  enableHnrModulation: false,
  hnrBreathiness: 0.1,
  enableSubglottalResonance: false,
  subglottalStrength: 0.15,
  enableSmileFormants: false,
  smileAmount: 0.2,
  enableGlottalization: false,
  glottalizationStrength: 0.3,
  enableHesitationSounds: false,
  hesitationProbability: 0.05,
  enableLombardEffect: false,
  enableRegisterTransitions: false,
  targetRegister: 0,
  enablePharyngealConstriction: false,
  pharyngealAmount: 0.2,
} as const;

const HUMANIZATION_FLAGS_OFF = {
  enableAmplitudeJitter: false,
  enablePitchDrift: false,
  enableNoiseFloor: false,
  enableVocalFry: false,
  enableLipSmacks: false,
  enableTempoVariation: false,
  enableOnsetSoftening: false,
  enableJitter: false,
  enableShimmer: false,
  enableHnrModulation: false,
  enableSubglottalResonance: false,
  enableSmileFormants: false,
  enableGlottalization: false,
  enableHesitationSounds: false,
  enableLombardEffect: false,
  enableRegisterTransitions: false,
  enablePharyngealConstriction: false,
} as const;

export const DEFAULT_CONFIG: Required<PostTTSConfig> = {
  sampleRate: 24000,
  enableSoftEdges: true,
  softEdgeMs: 10,
  enableBreath: false,
  breathProbability: 0.15,
  enableWarmth: false,
  warmthAmount: 0.25,
  enableDeEsser: true,
  enableCompression: false,
  compressionRatio: 1.5,
  compressionThresholdDb: -20,
  enablePresence: false,
  presenceBoostDb: 1.5,
  sessionId: 'unknown',
  personaId: 'ferni',
  enableMetrics: true,
  ...HUMANIZATION_DEFAULTS,
};

const SAFE_PRODUCTION_BASE = {
  enableSoftEdges: true,
  softEdgeMs: 10,
  enableBreath: false,
  breathProbability: 0.15,
  enableWarmth: true,
  warmthAmount: 0.25,
  enableCompression: true,
  compressionRatio: 1.5,
  compressionThresholdDb: -20,
  enablePresence: false,
  presenceBoostDb: 1.5,
  ...HUMANIZATION_DEFAULTS,
} satisfies Partial<PostTTSConfig>;

export const PostTTSPresets = {
  betterThanHuman: { ...SAFE_PRODUCTION_BASE } satisfies Partial<PostTTSConfig>,

  minimal: {
    enableBreath: false,
    enableWarmth: false,
    enableSoftEdges: true,
    softEdgeMs: 10,
    enableCompression: false,
    enablePresence: false,
    ...HUMANIZATION_FLAGS_OFF,
  } satisfies Partial<PostTTSConfig>,

  warmIntimate: {
    ...SAFE_PRODUCTION_BASE,
    softEdgeMs: 12,
    warmthAmount: 0.35,
    compressionThresholdDb: -22,
    presenceBoostDb: 0,
  } satisfies Partial<PostTTSConfig>,

  clearEnergetic: {
    ...SAFE_PRODUCTION_BASE,
    softEdgeMs: 8,
    breathProbability: 0.1,
    warmthAmount: 0.2,
    compressionRatio: 1.8,
    compressionThresholdDb: -18,
    enablePresence: true,
    presenceBoostDb: 1.5,
  } satisfies Partial<PostTTSConfig>,

  /** Deprecated alias keeping safe conservative defaults to prevent production audio degradation. */
  ultraRealistic: { ...SAFE_PRODUCTION_BASE } satisfies Partial<PostTTSConfig>,

  bypass: {
    enableBreath: false,
    enableWarmth: false,
    enableMicroPitch: false,
    enableSoftEdges: false,
    enableCompression: false,
    enablePresence: false,
    useSolaPitch: false,
    enableEmotionProsody: false,
    enableAdaptivePacing: false,
    ...HUMANIZATION_FLAGS_OFF,
  } satisfies Partial<PostTTSConfig>,
};

const PERSONA_PRESET_MAP: Readonly<Record<string, PostTTSPresetName>> = {
  ferni: 'betterThanHuman',
  'maya-santos': 'warmIntimate',
  maya: 'warmIntimate',
  'peter-john': 'clearEnergetic',
  peter: 'clearEnergetic',
  'jordan-barnes': 'clearEnergetic',
  jordan: 'clearEnergetic',
  'alex-chen': 'clearEnergetic',
  alex: 'clearEnergetic',
  'nayan-sharma': 'ultraRealistic',
  nayan: 'ultraRealistic',
};

export function getRecommendedPreset(personaId: string): keyof typeof PostTTSPresets {
  return PERSONA_PRESET_MAP[personaId.toLowerCase()] || 'betterThanHuman';
}

const PERSONA_OVERRIDE_KEYS: ReadonlyArray<Exclude<keyof PersonaHumanizationConfig, 'preset'>> = [
  'enableBreath',
  'breathProbability',
  'enableWarmth',
  'warmthAmount',
  'enableAmplitudeJitter',
  'amplitudeJitterDepth',
  'enablePitchDrift',
  'pitchDriftCents',
  'enableNoiseFloor',
  'noiseFloorDb',
  'useSolaPitch',
  'enableEmotionProsody',
  'enableAdaptivePacing',
  'enableVocalFry',
  'vocalFryDepth',
  'vocalFryDurationMs',
  'enableLipSmacks',
  'lipSmackProbability',
  'enableTempoVariation',
  'tempoVariationDepth',
  'enableOnsetSoftening',
  'enableJitter',
  'jitterAmount',
  'enableShimmer',
  'shimmerAmount',
  'enableHnrModulation',
  'hnrBreathiness',
  'enableSubglottalResonance',
  'subglottalStrength',
  'enableSmileFormants',
  'smileAmount',
  'enableGlottalization',
  'glottalizationStrength',
  'enableHesitationSounds',
  'hesitationProbability',
  'enableLombardEffect',
  'enableRegisterTransitions',
  'targetRegister',
  'enablePharyngealConstriction',
  'pharyngealAmount',
];

/** Build PostTTSConfig: priority sessionConfig > personaConfig > preset > DEFAULT_CONFIG. */
export function buildPersonaPostTTSConfig(
  personaId: string,
  personaConfig?: PersonaHumanizationConfig,
  sessionConfig?: Partial<PostTTSConfig>
): PostTTSConfig {
  const recommendedPreset = getRecommendedPreset(personaId);
  const presetName = personaConfig?.preset || recommendedPreset;
  const presetConfig = PostTTSPresets[presetName] || PostTTSPresets.betterThanHuman;

  const merged: PostTTSConfig = {
    ...DEFAULT_CONFIG,
    ...presetConfig,
    personaId,
  };

  if (personaConfig) {
    const target = merged as Record<string, unknown>;
    for (const key of PERSONA_OVERRIDE_KEYS) {
      const val = personaConfig[key];
      if (val !== undefined) target[key] = val;
    }
  }

  if (sessionConfig) {
    Object.assign(merged, sessionConfig);
  }

  log.debug(
    {
      personaId,
      preset: presetName,
      hasPersonaConfig: !!personaConfig,
      hasSessionConfig: !!sessionConfig,
      vocalFry: merged.enableVocalFry,
      lipSmacks: merged.enableLipSmacks,
      tempoVariation: merged.enableTempoVariation,
    },
    '🎭 Built persona-specific PostTTS config'
  );

  return merged;
}
