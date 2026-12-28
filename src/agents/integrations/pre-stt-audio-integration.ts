/**
 * Pre-STT Audio Integration
 *
 * Integrates the Rust Pre-STT processor for audio quality analysis and enhancement.
 *
 * ## Architecture Note
 *
 * For REALTIME models (Gemini Live, OpenAI Realtime), audio flows directly to the
 * model via LiveKit's internal pipeline. The SDK handles:
 *   WebRTC audio → Noise cancellation (Krisp) → WebSocket to model
 *
 * Our Pre-STT processor runs in PARALLEL for:
 * - Audio quality metrics and logging
 * - Detecting issues (clipping, low volume, noise levels)
 * - Twilio 8kHz detection and bandwidth extension metrics
 * - Debugging and monitoring
 *
 * This integration only measures: its processed audio is not what STT hears.
 * That is deliberate. Measured against Cartesia Ink-2
 * (scripts/audio-eval/stt-accuracy.ts, 2026-09-29): noise suppression raised
 * word errors on clean speech from 2.6% to 36.2% and on phone audio from 2.2%
 * to 51.1%; AGC + high-pass matched raw audio and cut a quiet speaker's errors
 * from 36.7% to 3.1%. Browser callers already get AGC, noise suppression and
 * echo cancellation from the browser (LiveKit's capture defaults), so their
 * audio goes to STT untouched. The Twilio bridge (twilio-stream-bridge.ts)
 * applies AGC + high-pass to phone audio before it reaches LiveKit.
 * LiveKit SIP callers get AGC + high-pass through PreSTTFrameProcessor
 * (pre-stt-frame-processor.ts), attached when their session starts.
 *
 * @module agents/integrations/pre-stt-audio-integration
 */

import type { AudioFrame } from '@livekit/rtc-node';
import type { voice } from '@livekit/agents';
import { getLogger } from '../../utils/safe-logger.js';
import {
  PreSTTProcessor,
  PreSTTPresets,
  getOrCreateProcessor,
  removeSessionProcessor,
  type PreSTTConfig,
} from '../shared/performance/pre-stt-transform.js';

const log = getLogger();

/**
 * Clipping is judged per window, not per call: a single full-scale frame early in a call
 * used to flag the rest of the call as clipping.
 */
const CLIP_WINDOW_FRAMES = 100;
/** Share of a window's frames at full scale that makes it a clipping burst. */
const CLIP_BURST_RATIO = 0.05;

interface ClippingWindow {
  /** Counts one frame; true only on the frame where a new clipping burst begins. */
  observe: (clipped: boolean) => boolean;
  snapshot: () => Pick<PreSTTAudioAnalysis, 'clippingDetected' | 'clippedFramesInWindow'>;
  reset: () => void;
}

function createClippingWindow(): ClippingWindow {
  let frames = 0;
  let clipped = 0;
  let lastWindowClipped = 0;
  let inBurst = false;
  return {
    observe: (isClipped) => {
      frames++;
      if (isClipped) clipped++;
      if (frames < CLIP_WINDOW_FRAMES) return false;
      const burst = clipped / frames >= CLIP_BURST_RATIO;
      const started = burst && !inBurst;
      inBurst = burst;
      lastWindowClipped = clipped;
      frames = 0;
      clipped = 0;
      return started;
    },
    snapshot: () => ({ clippingDetected: inBurst, clippedFramesInWindow: lastWindowClipped }),
    reset: () => {
      frames = 0;
      clipped = 0;
      lastWindowClipped = 0;
      inBurst = false;
    },
  };
}

// ============================================================================
// TYPES
// ============================================================================

export interface PreSTTAudioAnalysis {
  /** Number of frames processed */
  framesProcessed: number;
  /** Current AGC gain in dB */
  agcGainDb: number;
  /** Estimated noise floor (0-1) */
  noiseFloor: number;
  /** Peak level detected (0-1) */
  peakLevel: number;
  /** Whether the last full window was a clipping burst (clears once a window is clean) */
  clippingDetected: boolean;
  /** True only on the frame where a new clipping burst is first seen: warn on this */
  clippingBurstStarted: boolean;
  /** Clipped frames in the last full window */
  clippedFramesInWindow: number;
  /** Whether audio appears to be 8kHz (Twilio) */
  isTelephonyAudio: boolean;
  /** Sample rate of input audio */
  inputSampleRate: number;
  /** Processing latency in ms */
  processingLatencyMs: number;
}

export interface PreSTTIntegrationConfig {
  /** Session ID for logging */
  sessionId: string;
  /** User ID for metrics */
  userId?: string;
  /** Is this a telephony (Twilio) connection? */
  isTelephony?: boolean;
  /** Enable detailed logging */
  verbose?: boolean;
  /** Custom processor config */
  config?: PreSTTConfig;
}

export interface PreSTTIntegrationResult {
  /** Process an audio frame (parallel analysis) */
  processFrame: (frame: AudioFrame) => PreSTTAudioAnalysis | null;
  /** Get current analysis stats */
  getStats: () => PreSTTAudioAnalysis;
  /** Check if using Rust processor */
  isUsingRust: () => boolean;
  /** Reset analysis state */
  reset: () => void;
  /** Cleanup resources */
  cleanup: () => void;
}

// ============================================================================
// IMPLEMENTATION
// ============================================================================

/**
 * Initialize Pre-STT audio analysis integration.
 *
 * This runs in PARALLEL with the main audio path, providing metrics
 * and quality analysis without modifying the audio sent to STT.
 *
 * @example
 * ```typescript
 * const preStt = await initializePreSTTIntegration({
 *   sessionId,
 *   isTelephony: isPhoneCall,
 * });
 *
 * // In your audio processing loop:
 * const analysis = preStt.processFrame(frame);
 * if (analysis?.clippingBurstStarted) {
 *   log.warn({ sessionId }, 'Audio clipping detected');
 * }
 *
 * // Cleanup on session end
 * preStt.cleanup();
 * ```
 */
export async function initializePreSTTIntegration(
  config: PreSTTIntegrationConfig
): Promise<PreSTTIntegrationResult> {
  const { sessionId, userId, isTelephony = false, verbose = false } = config;

  // Select appropriate preset based on connection type
  const preset = isTelephony ? PreSTTPresets.twilio : PreSTTPresets.standard;
  const processorConfig = config.config || preset;

  // Create the processor (uses session-scoped caching)
  const processor = await getOrCreateProcessor(sessionId, processorConfig);

  // Track analysis state
  let framesProcessed = 0;
  let lastPeakLevel = 0;
  let clippingCount = 0;
  const clipping = createClippingWindow();
  let lastInputSampleRate = 16000;
  let totalProcessingTimeMs = 0;
  let isTelephonyDetected = isTelephony;

  log.info(
    {
      sessionId,
      userId,
      isTelephony,
      usingRust: processor.isUsingRust(),
      config: processorConfig,
    },
    '🎤 Pre-STT audio analysis initialized'
  );

  return {
    processFrame: (frame: AudioFrame): PreSTTAudioAnalysis | null => {
      try {
        const startTime = performance.now();

        // Extract audio data from frame
        // AudioFrame.data is a Uint8Array backing Int16 PCM
        const int16Data = new Int16Array(
          frame.data.buffer,
          frame.data.byteOffset,
          frame.data.byteLength / 2
        );

        // Detect sample rate (8kHz = Twilio telephony)
        lastInputSampleRate = frame.sampleRate;
        if (frame.sampleRate === 8000) {
          isTelephonyDetected = true;
        }

        // Process through Pre-STT (parallel analysis - we don't use the output for STT).
        // Enhanced audio (AGC + noise suppression) could be fed to STT in a pipeline
        // where we control the STT input; currently realtime models get raw audio from LiveKit.
        const isSpeech = detectSpeechActivity(int16Data);
        processor.processFrameI16(int16Data, isSpeech);

        // Calculate peak level
        let maxSample = 0;
        for (let i = 0; i < int16Data.length; i++) {
          const abs = Math.abs(int16Data[i]);
          if (abs > maxSample) maxSample = abs;
        }
        lastPeakLevel = maxSample / 32768;

        // Detect clipping (samples at max value), judged once per full window
        if (lastPeakLevel > 0.99) {
          clippingCount++;
        }
        const clippingBurstStarted = clipping.observe(lastPeakLevel > 0.99);

        framesProcessed++;
        const processingTime = performance.now() - startTime;
        totalProcessingTimeMs += processingTime;

        // Get processor stats
        const stats = processor.getStats();

        const analysis: PreSTTAudioAnalysis = {
          framesProcessed,
          agcGainDb: stats.agcGain,
          noiseFloor: 0, // Would need additional tracking
          peakLevel: lastPeakLevel,
          ...clipping.snapshot(),
          clippingBurstStarted,
          isTelephonyAudio: isTelephonyDetected,
          inputSampleRate: lastInputSampleRate,
          processingLatencyMs: processingTime,
        };

        // Verbose logging every 100 frames
        if (verbose && framesProcessed % 100 === 0) {
          log.debug(
            {
              sessionId,
              framesProcessed,
              agcGainDb: stats.agcGain.toFixed(2),
              peakLevel: lastPeakLevel.toFixed(3),
              avgLatencyMs: (totalProcessingTimeMs / framesProcessed).toFixed(2),
              clippingCount,
            },
            '🎤 Pre-STT audio stats'
          );
        }

        return analysis;
      } catch (err) {
        log.warn({ error: String(err), sessionId }, 'Pre-STT frame processing error');
        return null;
      }
    },

    getStats: (): PreSTTAudioAnalysis => {
      const stats = processor.getStats();
      return {
        framesProcessed,
        agcGainDb: stats.agcGain,
        noiseFloor: 0,
        peakLevel: lastPeakLevel,
        ...clipping.snapshot(),
        clippingBurstStarted: false,
        isTelephonyAudio: isTelephonyDetected,
        inputSampleRate: lastInputSampleRate,
        processingLatencyMs: framesProcessed > 0 ? totalProcessingTimeMs / framesProcessed : 0,
      };
    },

    isUsingRust: () => processor.isUsingRust(),

    reset: () => {
      processor.reset();
      framesProcessed = 0;
      lastPeakLevel = 0;
      clippingCount = 0;
      clipping.reset();
      totalProcessingTimeMs = 0;
      log.debug({ sessionId }, '🎤 Pre-STT analysis reset');
    },

    cleanup: () => {
      // Log final stats
      const avgLatency = framesProcessed > 0 ? totalProcessingTimeMs / framesProcessed : 0;
      log.info(
        {
          sessionId,
          totalFrames: framesProcessed,
          avgLatencyMs: avgLatency.toFixed(2),
          clippingEvents: clippingCount,
          usingRust: processor.isUsingRust(),
        },
        '🎤 Pre-STT audio analysis cleanup'
      );
      // The processor lives in a per-session registry; nothing removed it,
      // so every call left one behind for the life of the worker.
      removeSessionProcessor(sessionId);
    },
  };
}

/**
 * Simple speech activity detection using energy threshold.
 * Used to help the noise estimator know when to update.
 */
function detectSpeechActivity(samples: Int16Array): boolean {
  // Calculate RMS energy
  let sum = 0;
  for (let i = 0; i < samples.length; i++) {
    sum += samples[i] * samples[i];
  }
  const rms = Math.sqrt(sum / samples.length);

  // Normalize to 0-1 range and threshold
  const normalizedEnergy = rms / 32768;
  const SPEECH_THRESHOLD = 0.02; // ~-34 dB

  return normalizedEnergy > SPEECH_THRESHOLD;
}

// ============================================================================
// SESSION-LEVEL INTEGRATION
// ============================================================================

/**
 * Wire Pre-STT analysis into an AgentSession's audio processing.
 *
 * This attaches to the session's audio events and processes frames in parallel.
 * Does NOT modify the audio sent to STT - purely for monitoring and metrics.
 *
 * @example
 * ```typescript
 * const cleanup = await wirePreSTTToSession({
 *   session,
 *   sessionId,
 *   isTelephony: isPhoneCall,
 *   onClippingDetected: () => {
 *     log.warn('Audio clipping - user mic may be too loud');
 *   },
 * });
 *
 * // Later
 * cleanup();
 * ```
 */
export async function wirePreSTTToSession(options: {
  session: voice.AgentSession<unknown>;
  sessionId: string;
  userId?: string;
  isTelephony?: boolean;
  verbose?: boolean;
  onClippingDetected?: () => void;
  onLowVolume?: () => void;
}): Promise<() => void> {
  const { session, sessionId, userId, isTelephony, verbose, onClippingDetected, onLowVolume } =
    options;

  const integration = await initializePreSTTIntegration({
    sessionId,
    userId,
    isTelephony,
    verbose,
  });

  // Track for callbacks
  let hasReportedClipping = false;
  let hasReportedLowVolume = false;
  let lowVolumeFrameCount = 0;

  // Note: AgentSession doesn't expose raw audio frames directly.
  // This integration is designed for use with:
  // 1. The audio-processor.ts pattern (parallel stream processing)
  // 2. Future: Custom RoomIO that exposes audio frames
  //
  // For now, we provide the integration utilities and recommend
  // calling processFrame from wherever audio frames are accessible.

  log.info(
    {
      sessionId,
      isTelephony,
      usingRust: integration.isUsingRust(),
    },
    '🎤 Pre-STT wired to session (parallel analysis mode)'
  );

  return () => {
    integration.cleanup();
  };
}

// ============================================================================
// EXPORTS
// ============================================================================

export {
  PreSTTProcessor,
  PreSTTPresets,
  getOrCreateProcessor,
  type PreSTTConfig,
} from '../shared/performance/pre-stt-transform.js';
