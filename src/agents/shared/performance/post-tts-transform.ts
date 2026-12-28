/**
 * Post-TTS Audio Transform ("Better Than Human" Enhancement)
 *
 * Live calls no longer run the legacy mastering DSP chain: applyPostTTSEnhancement
 * runs Stage 2, whisper proximity EQ (EXPRESSIVE_REGISTERS=on), and the phone
 * profile only. Legacy presets and helpers remain below for backward compatibility.
 *
 * @module agents/shared/performance/post-tts-transform
 */

import { AudioFrame } from '@livekit/rtc-node';
import {
  TransformStream as NodeTransformStream,
  type ReadableStream as NodeReadableStream,
} from 'node:stream/web';

import { createLogger } from '../../../utils/safe-logger.js';
import { applyPhoneVoiceProfile } from './phone-voice-profile.js';
import { applyReplyAudioStage } from './reply-audio-stage.js';
import type { WhisperProximityOptions } from './whisper-proximity-eq.js';
import type {
  NativePostTtsConfig,
  NativePostTTSProcessorInstance,
  PostTtsEnhancementConfig,
  RustAudioModule,
} from './post-tts-native-types.js';
import type {
  PersonaHumanizationConfig,
  PostTTSConfig,
  PostTTSMetrics,
} from './post-tts-config-types.js';
import {
  applySoftAttackToFrame,
  applySoftReleaseToFrame,
  applyWhisperProximityEq,
  float32ToInt16,
  int16ToFloat32,
  jsApplySimpleCompression,
  jsApplySoftAttack,
  jsApplySoftRelease,
} from './post-tts-dsp.js';
import {
  DEFAULT_CONFIG,
  PostTTSPresets,
  buildPersonaPostTTSConfig,
  getRecommendedPreset,
} from './post-tts-presets.js';

const log = createLogger({ module: 'PostTTSTransform' });

// Moved to their own modules; re-exported so existing importers keep working.
export {
  analyzeContentComplexity,
  getRecommendedPacingFromComplexity,
} from './content-complexity.js';
export type { PersonaHumanizationConfig, PostTTSConfig, PostTTSMetrics };
export { DEFAULT_CONFIG, PostTTSPresets, buildPersonaPostTTSConfig, getRecommendedPreset };

// ============================================================================
// RUST NATIVE MODULE (Lazy loaded to avoid startup crash if not built)
// ============================================================================

let rustModule: RustAudioModule | null = null;
let rustLoadAttempted = false;
let hasStatefulProcessor = false;

/**
 * Lazily load the Rust native module
 */
async function getRustModule(): Promise<RustAudioModule | null> {
  if (rustModule) return rustModule;
  if (rustLoadAttempted) return null;

  rustLoadAttempted = true;

  try {
    // Dynamic import of the native addon
    // Cast through unknown because TypeScript doesn't know about NAPI exports
    const native = (await import('@ferni/audio')) as unknown;
    const module = native as RustAudioModule;

    // Check for NEW stateful processor (preferred)
    if (typeof module.NativePostTtsProcessor === 'function') {
      hasStatefulProcessor = true;
      log.info('🦀 Rust post-TTS module loaded with STATEFUL processor (butter smooth!)');
    }
    // Fall back to legacy stateless function
    else if (typeof module.enhanceTtsAudioInplace !== 'function') {
      log.warn('Rust module loaded but missing both stateful and legacy processors');
      return null;
    } else {
      log.info('🦀 Rust post-TTS module loaded (legacy stateless mode)');
    }

    rustModule = module;
    return rustModule;
  } catch (error) {
    log.warn(
      { error: String(error) },
      '⚠️ Rust post-TTS module not available - using JavaScript fallback'
    );
    return null;
  }
}

/**
 * Check if the stateful processor is available
 */
function hasStatefulProcessorAvailable(): boolean {
  return hasStatefulProcessor;
}

// ============================================================================
// METRICS
// ============================================================================

const metrics: PostTTSMetrics = {
  totalFramesProcessed: 0,
  totalProcessingTimeMs: 0,
  avgProcessingTimeMs: 0,
  maxProcessingTimeMs: 0,
  breathsInjected: 0,
  framesWithBreath: 0,
  bypassedFrames: 0,
};

/**
 * Get post-TTS processing metrics
 */
export function getPostTTSMetrics(): PostTTSMetrics {
  return { ...metrics };
}

/**
 * Reset metrics (for testing)
 */
export function resetPostTTSMetrics(): void {
  metrics.totalFramesProcessed = 0;
  metrics.totalProcessingTimeMs = 0;
  metrics.avgProcessingTimeMs = 0;
  metrics.maxProcessingTimeMs = 0;
  metrics.breathsInjected = 0;
  metrics.framesWithBreath = 0;
  metrics.bypassedFrames = 0;
}

// ============================================================================
// MAIN PROCESSING FUNCTION
// ============================================================================

/**
 * Process an audio frame with "Better Than Human" enhancements
 *
 * @param frame - Input AudioFrame from Cartesia TTS
 * @param config - Enhancement configuration
 * @returns Enhanced AudioFrame (or original if processing unavailable)
 */
async function processFrame(
  frame: AudioFrame,
  config: Required<PostTTSConfig>,
  rust: RustAudioModule | null
): Promise<AudioFrame> {
  const startTime = performance.now();

  // Get raw sample data from frame
  // AudioFrame stores Int16 PCM in frame.data (Uint8Array backing buffer)
  // We need to interpret it as Int16Array
  const frameData = frame.data;
  const int16Samples = new Int16Array(
    frameData.buffer,
    frameData.byteOffset,
    frameData.byteLength / 2
  );

  // Convert to Float32 for processing
  let float32Samples = int16ToFloat32(int16Samples);

  // Apply enhancements using Rust or JavaScript fallback
  if (rust) {
    // Use Rust for full enhancement pipeline (fastest)
    // Note: Rust config uses camelCase to match NAPI-RS conversion from snake_case
    const rustConfig: PostTtsEnhancementConfig = {
      sampleRate: config.sampleRate,
      enableBreath: config.enableBreath,
      enableWarmth: config.enableWarmth,
      enableMicroPitch: config.enableMicroPitch,
      enableSoftEdges: config.enableSoftEdges,
      enableCompression: config.enableCompression,
      enablePresence: config.enablePresence,
      breathProbability: config.breathProbability,
      warmthAmount: config.warmthAmount,
      pitchModulationCents: config.pitchModulationCents,
      softEdgeMs: config.softEdgeMs,
      compressionRatio: config.compressionRatio,
      compressionThresholdDb: config.compressionThresholdDb,
      presenceBoostDb: config.presenceBoostDb,
    };
    float32Samples = rust.enhanceTtsAudioInplace(float32Samples, rustConfig);
  } else {
    // JavaScript fallback (subset of features)
    if (config.enableSoftEdges) {
      jsApplySoftAttack(float32Samples, config.softEdgeMs, config.sampleRate);
      jsApplySoftRelease(float32Samples, config.softEdgeMs, config.sampleRate);
    }
    if (config.enableCompression) {
      jsApplySimpleCompression(
        float32Samples,
        config.compressionThresholdDb,
        config.compressionRatio
      );
    }
    // Note: warmth, presence, breath, micro-pitch require Rust
  }

  // Convert back to Int16
  const enhancedInt16 = float32ToInt16(float32Samples);

  // Create new AudioFrame with enhanced data
  const enhancedFrame = new AudioFrame(
    enhancedInt16,
    config.sampleRate,
    1, // mono
    enhancedInt16.length
  );

  // Track metrics
  const processingTime = performance.now() - startTime;
  metrics.totalFramesProcessed++;
  metrics.totalProcessingTimeMs += processingTime;
  metrics.avgProcessingTimeMs = metrics.totalProcessingTimeMs / metrics.totalFramesProcessed;
  if (processingTime > metrics.maxProcessingTimeMs) {
    metrics.maxProcessingTimeMs = processingTime;
  }

  return enhancedFrame;
}

// ============================================================================
// TRANSFORM STREAM
// ============================================================================

/**
 * Create a post-TTS transform stream that enhances audio frames
 *
 * NEW STATEFUL PROCESSING STRATEGY (Butter Smooth):
 * - Uses a STATEFUL Rust processor that maintains filter state between frames
 * - Crossfade overlap-add eliminates frame boundary artifacts
 * - Biquad filters persist state (no clicks at boundaries)
 * - Compressor maintains envelope (no pumping)
 * - De-esser reduces sibilance (4-8kHz)
 * - Look-ahead limiter prevents clipping
 * - Soft attack on first frame, soft release on last frame (automatic)
 *
 * LEGACY FALLBACK:
 * - If stateful processor unavailable, falls back to per-frame processing
 * - JavaScript fallback for minimal features when Rust not available
 *
 * Usage:
 * ```typescript
 * const audioStream = await someTTSFunction(text);
 * const enhancedStream = audioStream.pipeThrough(
 *   createPostTTSTransform({ sessionId, personaId })
 * );
 * ```
 */
export function createPostTTSTransform(
  config: PostTTSConfig = {}
): NodeTransformStream<AudioFrame, AudioFrame> {
  const fullConfig: Required<PostTTSConfig> = { ...DEFAULT_CONFIG, ...config };
  let rust: RustAudioModule | null = null;
  let statefulProcessor: NativePostTTSProcessorInstance | null = null;
  let frameCount = 0;
  let passThroughFormat = false;
  // Buffer the ORIGINAL (unprocessed) frame so we can process it with isLastFrame=true in flush
  // This prevents double-processing which causes audio artifacts
  let bufferedOriginalFrame: AudioFrame | null = null;
  // For legacy mode: buffer the processed frame
  let bufferedProcessedFrame: AudioFrame | null = null;
  let isFirstFrame = true;

  return new NodeTransformStream<AudioFrame, AudioFrame>({
    async start() {
      // Load Rust module during stream initialization
      rust = await getRustModule();

      if (rust && hasStatefulProcessorAvailable()) {
        // NEW: Create stateful processor (butter smooth mode)
        try {
          const processorConfig: NativePostTtsConfig = {
            sampleRate: fullConfig.sampleRate,
            // Warmth: subtle low-shelf boost (2.1dB = 0.35 * 6)
            enableWarmth: fullConfig.enableWarmth,
            warmthGainDb: fullConfig.warmthAmount * 6,
            // Presence: subtle clarity boost
            enablePresence: fullConfig.enablePresence,
            presenceGainDb: fullConfig.presenceBoostDb,
            // Compression: gentle dynamics control
            enableCompression: fullConfig.enableCompression,
            compThresholdDb: fullConfig.compressionThresholdDb,
            compRatio: fullConfig.compressionRatio,
            compAttackMs: 30, // Slower attack prevents pumping
            compReleaseMs: 300, // Longer release prevents breathing
            // Legacy de-esser: DISABLED - causes wideband gain modulation artifacts ("sparkler" sound)
            enableDeesser: false,
            // Split-band de-esser: ENABLED - professional quality, only attenuates high frequencies
            // This is the same technique used in hardware de-essers like Empirical Labs DerrEsser
            enableSplitbandDeesser: fullConfig.enableDeEsser,
            splitbandCrossoverFreq: 5000, // Split at 5kHz
            splitbandThresholdDb: -20, // Moderate threshold
            splitbandRatio: 4, // 4:1 compression on high band only
            // Limiter: soft limiter to prevent clipping
            enableLimiter: true,
            // Crossfade OFF: frames of one TTS stream are already continuous; blending
            // the emitted tail into the next head replayed audio and clicked at every
            // frame boundary. The Rust processor now ignores this flag as well.
            enableCrossfade: false,
            // Soft edges: gentle fade in/out at utterance boundaries
            softAttackMs: fullConfig.enableSoftEdges ? fullConfig.softEdgeMs : 0,
            softReleaseMs: fullConfig.enableSoftEdges ? fullConfig.softEdgeMs : 0,
            // =========================================================================
            // HUMANIZATION FEATURES - Make TTS sound natural
            // =========================================================================
            // Breath injection: subtle inhale at utterance start
            enableBreath: fullConfig.enableBreath,
            breathProbability: fullConfig.breathProbability,
            // Micro-pitch modulation: fast ~5Hz pitch wobble
            enableMicroPitch: fullConfig.enableMicroPitch,
            microPitchCents: fullConfig.pitchModulationCents,
            // Noise floor: very quiet room tone
            enableNoiseFloor: fullConfig.enableNoiseFloor,
            noiseFloorDb: fullConfig.noiseFloorDb,
            // Amplitude jitter: subtle volume variation
            enableAmplitudeJitter: fullConfig.enableAmplitudeJitter,
            amplitudeJitterDepth: fullConfig.amplitudeJitterDepth,
            // Pitch drift: slow wandering
            enablePitchDrift: fullConfig.enablePitchDrift,
            pitchDriftCents: fullConfig.pitchDriftCents,
            // =========================================================================
            // SOLA & EMOTION PROSODY - Better pitch shifting & emotional expression
            // =========================================================================
            // SOLA pitch: artifact-free pitch shifting using overlap-add
            useSolaPitch: fullConfig.useSolaPitch,
            // Emotion prosody: dynamically adjust pitch/rate based on emotion
            enableEmotionProsody: fullConfig.enableEmotionProsody,
            emotion: fullConfig.emotion,
            // Adaptive pacing: slow down for complex content
            enableAdaptivePacing: fullConfig.enableAdaptivePacing,
            contentComplexity: fullConfig.contentComplexity,
            // =========================================================================
            // ADVANCED HUMANIZATION - Ultra-realistic speech features
            // =========================================================================
            // Vocal fry: creaky voice effect at phrase endings
            enableVocalFry: fullConfig.enableVocalFry,
            vocalFryDepth: fullConfig.vocalFryDepth,
            vocalFryDurationMs: fullConfig.vocalFryDurationMs,
            // Lip smacks: natural mouth sounds between phrases
            enableLipSmacks: fullConfig.enableLipSmacks,
            lipSmackProbability: fullConfig.lipSmackProbability,
            // Tempo micro-variation: subtle speed changes within phrases
            enableTempoVariation: fullConfig.enableTempoVariation,
            tempoVariationDepth: fullConfig.tempoVariationDepth,
            // Onset softening: micro-fades on hard glottal attacks
            enableOnsetSoftening: fullConfig.enableOnsetSoftening,
            // =========================================================================
            // STATE-OF-THE-ART HUMANIZATION - December 2024
            // =========================================================================
            // Jitter: cycle-to-cycle pitch variation
            enableJitter: fullConfig.enableJitter,
            jitterAmount: fullConfig.jitterAmount,
            // Shimmer: cycle-to-cycle amplitude variation
            enableShimmer: fullConfig.enableShimmer,
            shimmerAmount: fullConfig.shimmerAmount,
            // HNR Modulation: breathiness/aspiration
            enableHnrModulation: fullConfig.enableHnrModulation,
            hnrBreathiness: fullConfig.hnrBreathiness,
            // Subglottal Resonance: chest cavity resonances
            enableSubglottalResonance: fullConfig.enableSubglottalResonance,
            subglottalStrength: fullConfig.subglottalStrength,
            // Smile Formant Shifts: emotional brightness
            enableSmileFormants: fullConfig.enableSmileFormants,
            smileAmount: fullConfig.smileAmount,
            // Glottalization: glottal stops at vowel onsets
            enableGlottalization: fullConfig.enableGlottalization,
            glottalizationStrength: fullConfig.glottalizationStrength,
            // Hesitation Phenomena: "um", "uh" sounds
            enableHesitationSounds: fullConfig.enableHesitationSounds,
            hesitationProbability: fullConfig.hesitationProbability,
            // Lombard Effect: noise adaptation
            enableLombardEffect: fullConfig.enableLombardEffect,
            // Register Transitions: modal/falsetto/fry
            enableRegisterTransitions: fullConfig.enableRegisterTransitions,
            targetRegister: fullConfig.targetRegister,
            // Pharyngeal Constriction: throat tension
            enablePharyngealConstriction: fullConfig.enablePharyngealConstriction,
            pharyngealAmount: fullConfig.pharyngealAmount,
          };

          statefulProcessor = new rust.NativePostTtsProcessor(processorConfig);
          statefulProcessor.startUtterance();

          log.info(
            {
              sessionId: fullConfig.sessionId,
              personaId: fullConfig.personaId,
              mode: 'stateful',
              features: {
                // No crossfade: removed from the Rust chain in 09790a3b5 (it
                // crackled at frame boundaries); soft edges shape the ends.
                softEdges: fullConfig.enableSoftEdges,
                splitbandDeesser: true,
                limiter: true,
                warmth: fullConfig.enableWarmth,
                presence: fullConfig.enablePresence,
                compression: fullConfig.enableCompression,
                // Humanization features
                breath: fullConfig.enableBreath,
                microPitch: fullConfig.enableMicroPitch,
                noiseFloor: fullConfig.enableNoiseFloor,
                amplitudeJitter: fullConfig.enableAmplitudeJitter,
                pitchDrift: fullConfig.enablePitchDrift,
                // SOLA & emotion prosody
                solaPitch: fullConfig.useSolaPitch,
                emotionProsody: fullConfig.enableEmotionProsody,
                adaptivePacing: fullConfig.enableAdaptivePacing,
                // Advanced humanization
                vocalFry: fullConfig.enableVocalFry,
                lipSmacks: fullConfig.enableLipSmacks,
                tempoVariation: fullConfig.enableTempoVariation,
                onsetSoftening: fullConfig.enableOnsetSoftening,
                // State-of-the-art humanization
                jitter: fullConfig.enableJitter,
                shimmer: fullConfig.enableShimmer,
                hnrModulation: fullConfig.enableHnrModulation,
                subglottalResonance: fullConfig.enableSubglottalResonance,
                smileFormants: fullConfig.enableSmileFormants,
                glottalization: fullConfig.enableGlottalization,
                hesitationSounds: fullConfig.enableHesitationSounds,
                lombardEffect: fullConfig.enableLombardEffect,
                registerTransitions: fullConfig.enableRegisterTransitions,
                pharyngealConstriction: fullConfig.enablePharyngealConstriction,
              },
            },
            '🧈 Post-TTS STATEFUL processor initialized (butter smooth + state-of-the-art humanization)'
          );
        } catch (error) {
          log.warn(
            { error: String(error) },
            'Failed to create stateful processor, falling back to legacy'
          );
          statefulProcessor = null;
        }
      } else if (rust) {
        log.info(
          { sessionId: fullConfig.sessionId, personaId: fullConfig.personaId },
          '🦀 Post-TTS Rust enhancement pipeline initialized (legacy mode)'
        );
      } else {
        log.info(
          { sessionId: fullConfig.sessionId },
          '📦 Post-TTS JavaScript fallback initialized (limited features)'
        );
      }
    },

    async transform(frame, controller) {
      frameCount++;
      const startTime = performance.now();

      // The DSP is set up for one sample rate, mono, and every output frame
      // is stamped with that format. A stream in any other format (checked
      // on its first frame; formats do not change mid-stream) passes through
      // untouched rather than being processed and mislabelled, which would
      // play it at the wrong speed and pitch.
      if (
        frameCount === 1 &&
        (frame.sampleRate !== fullConfig.sampleRate || frame.channels !== 1)
      ) {
        passThroughFormat = true;
        log.warn(
          {
            sessionId: fullConfig.sessionId,
            frameSampleRate: frame.sampleRate,
            frameChannels: frame.channels,
            configuredSampleRate: fullConfig.sampleRate,
          },
          'Post-TTS: audio format differs from the configured one, passing through'
        );
      }
      if (passThroughFormat) {
        controller.enqueue(frame);
        return;
      }

      try {
        // NEW: Use stateful processor if available
        if (statefulProcessor) {
          // STATEFUL MODE: Process the PREVIOUS buffered frame, buffer the CURRENT frame
          // This allows flush() to process the last frame with isLastFrame=true

          if (bufferedOriginalFrame) {
            // Process the PREVIOUS frame (not the last one)
            const prevFrameData = bufferedOriginalFrame.data;
            const prevInt16 = new Int16Array(
              prevFrameData.buffer,
              prevFrameData.byteOffset,
              prevFrameData.byteLength / 2
            );
            const prevFloat32 = int16ToFloat32(prevInt16);

            const stats = statefulProcessor.processFrame(prevFloat32, false);

            if (isFirstFrame) {
              isFirstFrame = false;
              log.debug(
                {
                  sessionId: fullConfig.sessionId,
                  sampleRate: fullConfig.sampleRate,
                  statefulMode: true,
                  firstFrameStats: stats,
                },
                '🎙️ Post-TTS processing first frame (stateful)'
              );
            }

            // Convert back and emit
            const enhancedInt16 = float32ToInt16(prevFloat32);
            const enhancedFrame = new AudioFrame(
              enhancedInt16,
              fullConfig.sampleRate,
              1,
              enhancedInt16.length
            );
            controller.enqueue(enhancedFrame);
          }

          // Buffer the CURRENT original frame for next iteration
          bufferedOriginalFrame = frame;
        } else {
          // LEGACY: Use stateless processing with manual boundary handling
          const noSoftEdgesConfig: Required<PostTTSConfig> = {
            ...fullConfig,
            enableSoftEdges: false,
          };
          let enhancedFrame = await processFrame(frame, noSoftEdgesConfig, rust);

          // FIRST FRAME: Apply soft attack (fade-in)
          if (isFirstFrame) {
            isFirstFrame = false;
            log.debug(
              {
                sessionId: fullConfig.sessionId,
                sampleRate: fullConfig.sampleRate,
                statefulMode: false,
              },
              '🎙️ Post-TTS processing first frame (legacy)'
            );

            if (fullConfig.enableSoftEdges) {
              enhancedFrame = applySoftAttackToFrame(
                enhancedFrame,
                fullConfig.softEdgeMs,
                fullConfig.sampleRate,
                rust
              );
            }
          }

          // Emit the PREVIOUS buffered frame (it's not the last one)
          if (bufferedProcessedFrame) {
            controller.enqueue(bufferedProcessedFrame);
          }
          bufferedProcessedFrame = enhancedFrame;
        }

        // Track metrics
        const processingTime = performance.now() - startTime;
        metrics.totalFramesProcessed++;
        metrics.totalProcessingTimeMs += processingTime;
        metrics.avgProcessingTimeMs = metrics.totalProcessingTimeMs / metrics.totalFramesProcessed;
        if (processingTime > metrics.maxProcessingTimeMs) {
          metrics.maxProcessingTimeMs = processingTime;
        }
      } catch (error) {
        // On error, pass through original frame
        log.warn(
          { error: String(error), sessionId: fullConfig.sessionId, frame: frameCount },
          'Post-TTS processing error - passing through original'
        );
        metrics.bypassedFrames++;

        // Emit any buffered frame
        if (statefulProcessor && bufferedOriginalFrame) {
          controller.enqueue(bufferedOriginalFrame);
          bufferedOriginalFrame = null;
        } else if (bufferedProcessedFrame) {
          controller.enqueue(bufferedProcessedFrame);
          bufferedProcessedFrame = null;
        }
        // Pass through current frame
        controller.enqueue(frame);
      }
    },

    flush(controller) {
      // Process and emit the last buffered frame
      if (statefulProcessor && bufferedOriginalFrame) {
        // STATEFUL: Process last ORIGINAL frame with isLastFrame: true
        // This applies soft release and finalizes crossfade
        // The frame has NOT been processed yet, so no double-processing!
        const frameData = bufferedOriginalFrame.data;
        const int16Samples = new Int16Array(
          frameData.buffer,
          frameData.byteOffset,
          frameData.byteLength / 2
        );
        const float32Samples = int16ToFloat32(int16Samples);

        const finalStats = statefulProcessor.processFrame(float32Samples, true);

        const enhancedInt16 = float32ToInt16(float32Samples);
        const finalFrame = new AudioFrame(
          enhancedInt16,
          fullConfig.sampleRate,
          1,
          enhancedInt16.length
        );

        controller.enqueue(finalFrame);

        log.debug(
          {
            sessionId: fullConfig.sessionId,
            finalStats,
            totalFrames: statefulProcessor.frameCount(),
          },
          '🎙️ Post-TTS processed final frame (stateful)'
        );
      } else if (bufferedProcessedFrame) {
        // LEGACY: Apply soft release to last frame
        if (fullConfig.enableSoftEdges) {
          bufferedProcessedFrame = applySoftReleaseToFrame(
            bufferedProcessedFrame,
            fullConfig.softEdgeMs,
            fullConfig.sampleRate,
            rust
          );
        }
        controller.enqueue(bufferedProcessedFrame);
      }

      // Log final metrics
      if (fullConfig.enableMetrics && frameCount > 0) {
        log.info(
          {
            sessionId: fullConfig.sessionId,
            personaId: fullConfig.personaId,
            framesProcessed: frameCount,
            avgProcessingTimeMs: metrics.avgProcessingTimeMs.toFixed(2),
            maxProcessingTimeMs: metrics.maxProcessingTimeMs.toFixed(2),
            breathsInjected: metrics.breathsInjected,
            bypassedFrames: metrics.bypassedFrames,
            statefulMode: statefulProcessor !== null,
            rustEnabled: rust !== null,
            softEdgesApplied: fullConfig.enableSoftEdges,
          },
          '📊 Post-TTS enhancement metrics'
        );
      }

      // Clean up stateful processor
      if (statefulProcessor) {
        statefulProcessor.reset();
        statefulProcessor = null;
      }
    },
  });
}

// ============================================================================
// STREAM WRAPPER FUNCTION
// ============================================================================

/** Wrap an audio stream with Stage 2, optional whisper proximity EQ, and phone voice profile. */
export async function applyPostTTSEnhancement(
  audioStream: NodeReadableStream<AudioFrame>,
  config: PostTTSConfig & WhisperProximityOptions = {},
  replyId?: string
): Promise<NodeReadableStream<AudioFrame>> {
  const staged = await applyReplyAudioStage(
    audioStream,
    config.sessionId,
    replyId,
    config.sampleRate
  );
  const whispered = applyWhisperProximityEq(staged, config);
  return applyPhoneVoiceProfile(whispered, config.sessionId);
}

/**
 * Check if post-TTS enhancement is available
 */
export async function isPostTTSAvailable(): Promise<boolean> {
  const rust = await getRustModule();
  return rust !== null;
}

// ============================================================================
// EXPORTS
// ============================================================================

export default {
  createPostTTSTransform,
  applyPostTTSEnhancement,
  isPostTTSAvailable,
  getPostTTSMetrics,
  resetPostTTSMetrics,
  PostTTSPresets,
};
