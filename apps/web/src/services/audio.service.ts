/**
 * Audio Service
 *
 * Manages audio playback, sound effects, and audio visualization.
 * Provides a type-safe API for audio operations.
 *
 * UPDATED: Now uses procedural sound generation (Web Audio API) as primary,
 * with MP3 fallback for backward compatibility. Procedural sounds are:
 * - On-brand (warm, zen, grounded)
 * - Unique per persona (based on their sonic signature)
 * - Zero file dependencies
 */

import { AUDIO } from '../config/index.js';
import { createLogger } from '../utils/logger.js';
import { computeGatedRms } from './audio-rms.js';
import {
  proceduralSounds,
  playProceduralSound,
  type ProceduralSoundEffect,
} from './procedural-sounds.service.js';
import { getSharedAudioContext } from './shared-audio-context.js';
import { soundGate, type Earcon } from './sound-director.js';

export { computeGatedRms, RMS_GAIN, RMS_NOISE_GATE } from './audio-rms.js';

const log = createLogger('Audio');

// Share one tab-wide AudioContext to avoid Safari/iOS concurrent context limits
const getAudioContext = (): AudioContext => getSharedAudioContext();

// ============================================================================
// TYPES
// ============================================================================

/**
 * Sound effect identifiers.
 */
/**
 * FIX BUG #23 & #98: Sound effects type derived from constants.
 * Add new sounds to SOUND_EFFECTS in config/index.ts.
 */
export type SoundEffect =
  | 'connect'
  | 'disconnect'
  | 'handoff-to-peter'
  | 'handoff-to-jack'
  | 'handoff-to-alex'
  | 'handoff-to-maya'
  | 'handoff-to-jordan'
  | 'handoff-to-nayan'
  | 'dramatic-entrance'
  // Cameo sounds - team member pop-in transitions
  | 'cameo-arrive'
  | 'cameo-return';

/**
 * Audio visualization callback.
 */
export type AudioVisualizationCallback = (volume: number) => void;

// ============================================================================
// AUDIO SERVICE
// ============================================================================

/**
 * Audio management service.
 */
class AudioService {
  private sounds: Map<SoundEffect, HTMLAudioElement> = new Map();
  private visualizationCallback: AudioVisualizationCallback | null = null;
  private audioContext: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private animationFrame: number | null = null;
  private mediaSource: MediaElementAudioSourceNode | null = null;
  /**
   * FIX: Store MediaStreamSource to prevent garbage collection.
   * Without this reference, the source gets GC'd and the analyser
   * receives no audio data, causing all volume readings to be 0.
   */
  private mediaStreamSource: MediaStreamAudioSourceNode | null = null;
  private attachedElement: HTMLAudioElement | null = null;
  /** FIX BUG #59: Track currently playing handoff sound to prevent overlap */
  private currentHandoffSound: HTMLAudioElement | null = null;
  /** Prefer procedural sounds over MP3 files */
  private useProceduralSounds = true;
  /** Track if procedural sounds are initialized */
  private proceduralInitialized = false;

  /**
   * Initialize the audio service and preload sounds.
   * Non-blocking - starts loading sounds in background.
   */
  initialize(): void {
    // Initialize procedural sounds (preferred)
    if (proceduralSounds.isAvailable()) {
      void proceduralSounds.initialize().then((success) => {
        this.proceduralInitialized = success;
        if (success) {
          log.info('Procedural sounds enabled (on-brand, per-persona)');
        }
      });
    }

    // Start preloading MP3 sounds in background as fallback
    // Sounds will be available when they finish loading
    void this.preloadSounds();
  }

  /**
   * FIX BUG #61: Default fallback sound when requested sound is missing
   */
  private readonly FALLBACK_SOUND: SoundEffect = 'connect';

  /**
   * Check if a sound effect can be played procedurally.
   */
  private canPlayProcedurally(effect: SoundEffect): boolean {
    if (!this.useProceduralSounds || !this.proceduralInitialized) return false;

    // All our standard effects can be played procedurally
    const proceduralEffects: SoundEffect[] = [
      'connect',
      'disconnect',
      'dramatic-entrance',
      'cameo-arrive',
      'cameo-return',
      'handoff-to-peter',
      'handoff-to-jack',
      'handoff-to-alex',
      'handoff-to-maya',
      'handoff-to-jordan',
      'handoff-to-nayan',
    ];

    return proceduralEffects.includes(effect) || effect.startsWith('handoff-to-');
  }

  /**
   * Play a sound effect.
   * Prefers procedural sounds (on-brand, no files needed).
   * Falls back to MP3 if procedural unavailable.
   */
  async playSound(effect: SoundEffect): Promise<void> {
    if (!soundGate('effects', effect)) return;
    // Try procedural sound first (preferred)
    if (this.canPlayProcedurally(effect)) {
      try {
        await playProceduralSound(effect as ProceduralSoundEffect);
        return;
      } catch (error) {
        log.debug(`Procedural sound failed for ${effect}, trying MP3 fallback:`, error);
      }
    }

    // Fallback to MP3
    let audio = this.sounds.get(effect);

    // FIX BUG #61: Try fallback sound if primary isn't loaded
    if (!audio) {
      log.warn(`Sound effect not loaded: ${effect}, trying fallback`);
      audio = this.sounds.get(this.FALLBACK_SOUND);
      if (!audio) {
        log.warn(`Fallback sound '${this.FALLBACK_SOUND}' also not loaded, skipping`);
        return;
      }
    }

    try {
      audio.currentTime = 0;
      // FIX BUG #60: Use normalized volume
      audio.volume = this.getNormalizedVolume(effect);
      await audio.play();
    } catch (error) {
      // Autoplay policy may block this - that's OK
      log.debug(`Could not play sound ${effect}:`, error);
    }
  }

  /**
   * Play a sound effect and wait for it to finish.
   * Returns a promise that resolves when the sound ends.
   * FIX BUG #61: Falls back to 'connect' sound if the requested sound is missing.
   */
  /**
   * FIX BUG #60: Get normalized volume for a specific sound effect.
   * Uses per-sound multipliers to balance volume levels.
   */
  private getNormalizedVolume(effect: SoundEffect): number {
    const baseVolume = AUDIO.VOLUMES.EFFECTS;
    const multiplier = AUDIO.SOUND_VOLUME_MULTIPLIERS[effect] ?? 1.0;
    return Math.min(1.0, Math.max(0.0, baseVolume * multiplier));
  }

  async playSoundAndWait(effect: SoundEffect, earcon?: Earcon, personaId?: string): Promise<void> {
    if (!soundGate('effects', effect, earcon, personaId)) return;
    // Try procedural sound first (preferred)
    if (this.canPlayProcedurally(effect)) {
      try {
        await playProceduralSound(effect as ProceduralSoundEffect);
        return;
      } catch (error) {
        log.debug(`Procedural sound failed for ${effect}, trying MP3 fallback:`, error);
      }
    }

    // Fallback to MP3
    let audio = this.sounds.get(effect);

    // FIX BUG #61: Try fallback sound if primary isn't loaded
    if (!audio) {
      log.warn(`Sound effect not loaded: ${effect}, trying fallback`);
      audio = this.sounds.get(this.FALLBACK_SOUND);
      if (!audio) {
        log.warn(`Fallback sound '${this.FALLBACK_SOUND}' also not loaded, skipping`);
        return;
      }
    }

    try {
      audio.currentTime = 0;
      // FIX BUG #60: Use normalized volume
      audio.volume = this.getNormalizedVolume(effect);

      return new Promise<void>((resolve) => {
        const onEnded = () => {
          audio.removeEventListener('ended', onEnded);
          audio.removeEventListener('error', onError);
          resolve();
        };
        const onError = () => {
          audio.removeEventListener('ended', onEnded);
          audio.removeEventListener('error', onError);
          resolve();
        };

        audio.addEventListener('ended', onEnded, { once: true });
        audio.addEventListener('error', onError, { once: true });

        audio.play().catch(() => {
          // Autoplay policy may block this - resolve anyway
          resolve();
        });
      });
    } catch (error) {
      // Autoplay policy may block this - that's OK
      log.debug(`Could not play sound ${effect}:`, error);
    }
  }

  /**
   * Play a handoff sound with proper timing: sound → pause → voice.
   * This ensures the transition feels natural and not rushed.
   * FIX BUG #59: Stops any currently playing handoff sound to prevent overlap.
   * FIX BUG #62: Now handles audio context errors gracefully.
   *
   * Updated to prefer procedural sounds (on-brand, per-persona signatures).
   */
  async playHandoffSound(effect: SoundEffect, pauseMs = 300, personaId?: string): Promise<void> {
    try {
      // FIX BUG #59: Stop any currently playing handoff sound to prevent overlap
      if (this.currentHandoffSound && !this.currentHandoffSound.paused) {
        this.currentHandoffSound.pause();
        this.currentHandoffSound.currentTime = 0;
        log.debug('Stopped previous handoff sound to prevent overlap');
      }

      // Resume audio contexts if suspended
      if (this.audioContext?.state === 'suspended') {
        try {
          await this.audioContext.resume();
        } catch (resumeError) {
          log.debug('Failed to resume audio context, continuing anyway:', resumeError);
        }
      }

      // Also resume procedural sounds context
      if (this.useProceduralSounds && this.proceduralInitialized) {
        try {
          await proceduralSounds.resume();
        } catch {
          // Ignore - procedural sounds may not be available
        }
      }

      // FIX BUG #59: Track the sound we're about to play (for MP3 fallback)
      const audio = this.sounds.get(effect) ?? this.sounds.get(this.FALLBACK_SOUND);
      if (audio) {
        this.currentHandoffSound = audio;
      }

      await this.playSoundAndWait(effect, 'handoff', personaId); // the moment is the earcon, any sound

      // Clear reference after sound completes
      this.currentHandoffSound = null;

      // Add a pause after the sound before the voice starts
      await new Promise((resolve) => setTimeout(resolve, pauseMs));
    } catch (error) {
      // FIX BUG #62: Don't let audio errors block the handoff
      log.warn(`Handoff sound failed (${effect}), continuing with transition:`, error);
      this.currentHandoffSound = null;
      // Still pause briefly to maintain timing feel, even without sound
      await new Promise((resolve) => setTimeout(resolve, Math.min(pauseMs, 150)));
    }
  }

  /**
   * Attach visualization to an audio track.
   */
  async attachVisualization(
    track: MediaStreamTrack,
    callback: AudioVisualizationCallback
  ): Promise<() => void> {
    this.visualizationCallback = callback;

    try {
      // Create audio context if needed (with Safari fallback)
      if (!this.audioContext) {
        this.audioContext = getAudioContext();
      }

      // CRITICAL: Resume context if suspended (browser autoplay policy)
      if (this.audioContext.state === 'suspended') {
        await this.audioContext.resume();
      }

      // Create analyser
      this.analyser = this.audioContext.createAnalyser();
      this.analyser.fftSize = 256;

      // Create media stream source for VISUALIZATION ONLY
      // Audio playback is handled by the HTML audio element from track.attach()
      const stream = new MediaStream([track]);
      // FIX: Store the source reference to prevent garbage collection!
      // Without this, the MediaStreamSource gets GC'd and the analyser
      // receives no audio data, causing all volume readings to be 0.
      this.mediaStreamSource = this.audioContext.createMediaStreamSource(stream);
      this.mediaStreamSource.connect(this.analyser);

      // DO NOT connect to destination - audio is already playing via track.attach()
      // Connecting here would cause DOUBLE playback and robotic/phaser sound!
      // this.analyser.connect(this.audioContext.destination);

      // Start visualization loop
      this.startVisualizationLoop();

      // Return cleanup function
      return () => this.stopVisualization();
    } catch (error) {
      log.error('Failed to attach visualization:', error);
      return () => {
        /* noop */
      };
    }
  }

  /**
   * Attach visualization to an HTML audio element.
   * This captures the actual audio data flowing through the element.
   */
  attachAudioElementVisualization(
    audioElement: HTMLAudioElement,
    callback: AudioVisualizationCallback
  ): () => void {
    // Prevent re-attaching to the same element (causes errors)
    if (this.attachedElement === audioElement) {
      this.visualizationCallback = callback;
      return () => this.stopVisualization();
    }

    // Clean up any previous attachment
    this.stopVisualization();

    this.visualizationCallback = callback;
    this.attachedElement = audioElement;

    try {
      // Create audio context if needed (with Safari fallback)
      if (!this.audioContext) {
        this.audioContext = getAudioContext();
      }

      // Resume if suspended
      if (this.audioContext.state === 'suspended') {
        void this.audioContext.resume();
      }

      // Create analyser with good settings for voice
      this.analyser = this.audioContext.createAnalyser();
      this.analyser.fftSize = 256;
      this.analyser.smoothingTimeConstant = 0.3; // More responsive for voice

      // Create media element source - this routes audio through Web Audio API
      // Note: Can only call this once per audio element!
      this.mediaSource = this.audioContext.createMediaElementSource(audioElement);

      // Connect: source -> analyser -> destination
      // We MUST connect to destination, otherwise audio won't play!
      this.mediaSource.connect(this.analyser);
      this.analyser.connect(this.audioContext.destination);

      // Start visualization loop
      this.startVisualizationLoop();

      // Return cleanup function
      return () => this.stopVisualization();
    } catch (error) {
      log.error('Failed to attach audio element visualization:', error);
      // Still try to play audio even if visualization fails
      return () => {
        /* noop */
      };
    }
  }

  /**
   * Stop visualization.
   */
  stopVisualization(): void {
    if (this.animationFrame) {
      cancelAnimationFrame(this.animationFrame);
      this.animationFrame = null;
    }
    this.visualizationCallback = null;

    // MediaStreamSource can be safely disconnected (doesn't affect playback)
    // since audio plays through the HTML audio element, not Web Audio API
    if (this.mediaStreamSource) {
      try {
        this.mediaStreamSource.disconnect();
      } catch {
        // Already disconnected - ignore
      }
      this.mediaStreamSource = null;
    }

    // Note: Don't disconnect mediaSource (MediaElementSource) - that would stop audio playback!
    // The connection remains until the audio element is removed from DOM
  }

  /**
   * Get current audio volume (0-1).
   * Uses frequency data for volume detection.
   */
  getCurrentVolume(): number {
    if (!this.analyser) return 0;

    // Use frequency data - more intuitive for volume
    const dataArray = new Uint8Array(this.analyser.frequencyBinCount);
    this.analyser.getByteFrequencyData(dataArray);

    // Find max value in frequency bins (good for detecting any sound)
    let max = 0;
    let sum = 0;
    for (let i = 0; i < dataArray.length; i++) {
      const val = dataArray[i] ?? 0;
      if (val > max) max = val;
      sum += val;
    }

    // Use combination of max and average for robust volume
    const avg = sum / dataArray.length;
    const combined = (max * 0.6 + avg * 0.4) / 255;

    // Amplify - voice often has low values
    const amplified = Math.min(1, combined * 3);

    return amplified;
  }

  /** Gated time-domain RMS of the agent audio (0-1), or null with no analyser. */
  getRmsVolume(): number | null {
    if (!this.analyser) return null;
    const samples = new Uint8Array(this.analyser.fftSize);
    this.analyser.getByteTimeDomainData(samples);
    return computeGatedRms(samples);
  }

  /**
   * Resume audio context (required after user interaction).
   */
  async resumeContext(): Promise<void> {
    if (this.audioContext?.state === 'suspended') {
      await this.audioContext.resume();
    }
  }

  /**
   * Clean up resources.
   */
  dispose(): void {
    this.stopVisualization();

    // Detach local nodes without closing the tab-wide shared AudioContext,
    // which sibling services (earcons, ambient sounds) continue to use.
    if (this.analyser) {
      try {
        this.analyser.disconnect();
      } catch {
        /* already disconnected */
      }
      this.analyser = null;
    }
    this.audioContext = null;

    // Clean up procedural sounds
    proceduralSounds.dispose();
    this.proceduralInitialized = false;

    // Clear preloaded sounds
    this.sounds.clear();
  }

  /**
   * Enable or disable procedural sounds.
   * When disabled, falls back to MP3 files.
   */
  setProceduralSoundsEnabled(enabled: boolean): void {
    this.useProceduralSounds = enabled;
    log.info(`Procedural sounds ${enabled ? 'enabled' : 'disabled'}`);
  }

  // ============================================================================
  // PRIVATE METHODS
  // ============================================================================

  /**
   * Preload all sound effects.
   * IMPORTANT: Uses timeout to prevent hanging on iOS Safari where
   * oncanplaythrough may never fire due to autoplay restrictions.
   */
  private async preloadSounds(): Promise<void> {
    const soundMap: Record<SoundEffect, string> = {
      connect: AUDIO.SOUNDS.CONNECT,
      disconnect: AUDIO.SOUNDS.DISCONNECT,
      'handoff-to-peter': AUDIO.SOUNDS.HANDOFF_TO_PETER,
      'handoff-to-jack': AUDIO.SOUNDS.HANDOFF_TO_JACK,
      'handoff-to-alex': AUDIO.SOUNDS.HANDOFF_TO_ALEX,
      'handoff-to-maya': AUDIO.SOUNDS.HANDOFF_TO_MAYA,
      'handoff-to-jordan': AUDIO.SOUNDS.HANDOFF_TO_JORDAN,
      'handoff-to-nayan': AUDIO.SOUNDS.HANDOFF_TO_NAYAN,
      'dramatic-entrance': AUDIO.SOUNDS.DRAMATIC_ENTRANCE,
      // Cameo sounds - team member pop-in transitions
      'cameo-arrive': AUDIO.SOUNDS.CAMEO_ARRIVE,
      'cameo-return': AUDIO.SOUNDS.CAMEO_RETURN,
    };

    const LOAD_TIMEOUT_MS = 2000; // Don't wait more than 2 seconds per sound

    const loadPromises = Object.entries(soundMap).map(async ([effect, path]) => {
      const audio = new Audio();
      audio.preload = 'auto';

      // Store immediately so it's available even if not fully loaded
      this.sounds.set(effect as SoundEffect, audio);

      return new Promise<void>((resolve) => {
        // Timeout to prevent hanging on iOS Safari
        const timeout = setTimeout(() => {
          log.debug(`Sound load timeout: ${path}`);
          resolve();
        }, LOAD_TIMEOUT_MS);

        audio.oncanplaythrough = () => {
          clearTimeout(timeout);
          resolve();
        };
        audio.onerror = () => {
          clearTimeout(timeout);
          log.warn(`Failed to load sound: ${path}`);
          resolve();
        };
        audio.src = path;
      });
    });

    await Promise.all(loadPromises);
  }

  /**
   * Start the visualization animation loop.
   */
  private startVisualizationLoop(): void {
    const update = () => {
      if (!this.analyser || !this.visualizationCallback) {
        return;
      }

      const volume = this.getCurrentVolume();
      this.visualizationCallback(volume);
      this.animationFrame = requestAnimationFrame(update);
    };

    update();
  }
}

// ============================================================================
// SINGLETON EXPORT
// ============================================================================

/**
 * Singleton audio service instance.
 */
export const audioService = new AudioService();
