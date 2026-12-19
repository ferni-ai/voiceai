/**
 * Tight-Paced Rust 4-Layer Duplex Audio Output (`DUPLEX_AUDIO_MIXER`, off by default).
 *
 * Sits right in front of LiveKit's `AudioOutput` / `AudioSource` to replace coarse
 * half-duplex `clearQueue()` barge-in cliffs with human full-duplex audio physics:
 * - Queues only 1-3 frames (20-60 ms) ahead of LiveKit's playout instead of ~1000 ms
 * - On `uncertain_overlap`: ducks Ferni -8 dB smoothly over 40 ms; if the caller only
 *   said "mm-hmm", swells back to 0 dB with zero pause and zero stutter
 * - On `confirmed_interrupt`: applies a smooth 40 ms fade-out, flushes unplayed speech,
 *   and calls `onInterruptDelivered(deliveredSpeechMs)` so `DeliveredBoundaryLedger`
 *   truncates chat history to the exact syllable the caller heard
 * - Mixes Layer 1 room air, Layer 2 reflexive nonverbals/backchannels, Layer 3 speech
 *   (with entrainment loudness trim), and Layer 4 sidechain-ducked music in Rust
 * - Supports optional stereo panning (`channels: 2`, `setPan(-1..1)`) for multi-persona calls.
 *
 * @module agents/multi-agent/duplex-audio-output
 */

import { createRequire } from 'node:module';
import { AudioFrame } from '@livekit/rtc-node';
import { flagOn, type Env } from '../../config/env-flag.js';
import { createLogger } from '../../utils/safe-logger.js';

const log = createLogger({ module: 'DuplexAudioOutput' });
const require = createRequire(import.meta.url);

export function duplexAudioMixerOn(env: Env = process.env): boolean {
  return flagOn('DUPLEX_AUDIO_MIXER', env);
}

export type DuplexOverlapState = 'clear' | 'uncertain_overlap' | 'confirmed_interrupt';

export interface DuplexMixTick {
  readonly frame: AudioFrame;
  readonly deliveredSpeechMs: number;
  readonly queuedSpeechMs: number;
  readonly speechGain: number;
  readonly musicGain: number;
  readonly interruptFadeComplete: boolean;
  readonly overlapState: DuplexOverlapState;
}

interface NativeDuplexMixerLike {
  beginReply: () => void;
  pushSpeech: (samples: Int16Array) => void;
  pushOverlay: (samples: Int16Array) => void;
  triggerNonverbalOverlay: (
    kind: string,
    durationMs: number,
    intensity: number,
    speakerF0Hz?: number
  ) => boolean;
  pushMusic: (samples: Int16Array) => void;
  setOverlapState: (state: string) => void;
  setCallerActivity: (rms: number) => void;
  setEntrainmentGainDb: (gainDb: number) => void;
  setPan: (pan: number) => void;
  setRoomAirEnabled: (enabled: boolean) => void;
  renderFrame: (samplesPerChannel: number) => {
    pcm: Int16Array;
    channels: number;
    sampleRate: number;
    deliveredSpeechMs: number;
    queuedSpeechMs: number;
    speechGain: number;
    musicGain: number;
    interruptFadeComplete: boolean;
    overlapState: string;
  };
}

type NativeDuplexMixerCtor = new (config?: {
  sampleRate?: number;
  channels?: number;
  roomAirEnabled?: boolean;
  uncertainDuckGain?: number;
  rampMs?: number;
  musicDuckGain?: number;
}) => NativeDuplexMixerLike;

export interface DuplexAudioControllerOptions {
  readonly sampleRate?: number;
  readonly channels?: 1 | 2;
  readonly frameMs?: number;
  readonly roomAirEnabled?: boolean;
  readonly rampMs?: number;
  readonly onInterruptDelivered?: (deliveredSpeechMs: number) => void;
  readonly onFrameMixed?: (frame: AudioFrame) => void | Promise<void>;
  readonly ctor?: NativeDuplexMixerCtor | null;
}

function loadNativeMixerCtor(): NativeDuplexMixerCtor | null {
  try {
    const mod = require('@ferni/audio') as { NativeDuplexMixer?: NativeDuplexMixerCtor };
    return typeof mod.NativeDuplexMixer === 'function' ? mod.NativeDuplexMixer : null;
  } catch (error) {
    log.debug({ error: String(error) }, 'NativeDuplexMixer unavailable');
    return null;
  }
}

/**
 * Deterministic 20 ms paced controller wrapping `NativeDuplexMixer` for LiveKit `AudioSource`.
 */
export class DuplexAudioController {
  private readonly mixer: NativeDuplexMixerLike | null;
  private readonly sampleRate: number;
  private readonly channels: 1 | 2;
  private readonly samplesPerFrame: number;
  private readonly onInterruptDelivered?: (deliveredSpeechMs: number) => void;
  private readonly onFrameMixed?: (frame: AudioFrame) => void | Promise<void>;
  private interruptReported = false;
  private lastDeliveredSpeechMs = 0;

  constructor(options: DuplexAudioControllerOptions = {}) {
    this.sampleRate = options.sampleRate ?? 24_000;
    this.channels = options.channels ?? 1;
    const frameMs = options.frameMs ?? 20;
    this.samplesPerFrame = Math.max(1, Math.round((this.sampleRate * frameMs) / 1000));
    this.onInterruptDelivered = options.onInterruptDelivered;
    this.onFrameMixed = options.onFrameMixed;

    const Ctor = options.ctor !== undefined ? options.ctor : loadNativeMixerCtor();
    this.mixer = Ctor
      ? new Ctor({
          sampleRate: this.sampleRate,
          channels: this.channels,
          roomAirEnabled: options.roomAirEnabled ?? true,
          rampMs: options.rampMs ?? 40,
        })
      : null;
  }

  get isNativeActive(): boolean {
    return this.mixer !== null;
  }

  beginReply(): void {
    this.interruptReported = false;
    this.lastDeliveredSpeechMs = 0;
    this.mixer?.beginReply();
  }

  pushSpeechFrame(frame: AudioFrame): void {
    if (!this.mixer) return;
    const pcm = new Int16Array(
      frame.data.buffer,
      frame.data.byteOffset,
      Math.floor(frame.data.byteLength / 2)
    );
    this.mixer.pushSpeech(pcm);
  }

  pushOverlayPcm(samples: Int16Array): void {
    this.mixer?.pushOverlay(samples);
  }

  triggerNonverbalOverlay(
    kind: 'breath' | 'sigh',
    durationMs: number,
    intensity = 0.65,
    speakerF0Hz?: number
  ): boolean {
    return this.mixer?.triggerNonverbalOverlay(kind, durationMs, intensity, speakerF0Hz) ?? false;
  }

  pushMusicPcm(samples: Int16Array): void {
    this.mixer?.pushMusic(samples);
  }

  setOverlapState(state: DuplexOverlapState): void {
    if (state !== 'confirmed_interrupt') {
      this.interruptReported = false;
    }
    this.mixer?.setOverlapState(state);
  }

  setCallerActivity(rms: number): void {
    this.mixer?.setCallerActivity(rms);
  }

  setEntrainmentGainDb(gainDb: number): void {
    this.mixer?.setEntrainmentGainDb(gainDb);
  }

  /** Set subtle stereo persona pan (-1 left .. 0 center .. +1 right). */
  setStereoPan(pan: number): void {
    this.mixer?.setPan(pan);
  }

  setRoomAirEnabled(enabled: boolean): void {
    this.mixer?.setRoomAirEnabled(enabled);
  }

  /** Render the next tightly paced 20 ms mixed `AudioFrame` for LiveKit's `AudioSource`. */
  async renderNextTick(): Promise<DuplexMixTick | null> {
    if (!this.mixer) return null;
    const r = this.mixer.renderFrame(this.samplesPerFrame);
    const frame = new AudioFrame(r.pcm, r.sampleRate, r.channels, this.samplesPerFrame);
    this.lastDeliveredSpeechMs = r.deliveredSpeechMs;

    if (r.interruptFadeComplete && !this.interruptReported) {
      this.interruptReported = true;
      this.onInterruptDelivered?.(r.deliveredSpeechMs);
    }

    if (this.onFrameMixed) {
      await this.onFrameMixed(frame);
    }

    return {
      frame,
      deliveredSpeechMs: r.deliveredSpeechMs,
      queuedSpeechMs: r.queuedSpeechMs,
      speechGain: r.speechGain,
      musicGain: r.musicGain,
      interruptFadeComplete: r.interruptFadeComplete,
      overlapState: r.overlapState as DuplexOverlapState,
    };
  }

  get deliveredSpeechMs(): number {
    return this.lastDeliveredSpeechMs;
  }
}

/** Recommended subtle stereo pan angle (-1..1) for multi-persona roundtable clarity. */
export function personaStereoPan(personaIndex: number, totalPersonas: number): number {
  if (totalPersonas <= 1) return 0;
  // Keep within a gentle ±0.35 stereo field (~±20° perceived angle) so headphones stay natural
  const span = 0.7;
  const clampedIdx = Math.max(0, Math.min(totalPersonas - 1, personaIndex));
  return Number((-span / 2 + (clampedIdx / (totalPersonas - 1)) * span).toFixed(3));
}
