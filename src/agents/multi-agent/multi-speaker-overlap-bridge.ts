/**
 * Live Multi-Speaker 4-Slot AOSC & Simultaneous Overlap Bridge (Frontier v14).
 *
 * Bridges Rust `NativeMultiSpeakerDiarizer` (`apps/rust-perf/src/multi_speaker_diarizer.rs`)
 * into shared-mic multi-party rooms:
 * - Tracks up to 4 concurrent/switching speakers (`SPEAKER_00..03` or enrolled voiceprints).
 * - Detects simultaneous multi-speaker overlap (e.g., two family members laughing or speaking
 *   at once) and formats a concise conversational room-awareness cue for the LLM.
 * - Requires a SHA-256-verified ECAPA ONNX speaker model (`SPEAKER_MODEL_PATH` /
 *   `SPEAKER_MODEL_SHA256`); if unavailable, warns once per process and disables overlap
 *   detection so DSP fallback never locks out the account owner.
 *
 * @module agents/multi-agent/multi-speaker-overlap-bridge
 */

import { createRequire } from 'node:module';
import type { Env } from '../../config/env-flag.js';
// eslint-disable-next-line no-restricted-imports -- ESM NodeNext has no path aliases
import {
  checkSpeakerModelConfig,
  getCachedVerifiedSpeakerModel,
  getVerifiedSpeakerModel,
} from '../../services/voice/speaker-embedding-worker.js';
import { createLogger } from '../../utils/safe-logger.js';

const require = createRequire(import.meta.url);
const log = createLogger({ module: 'MultiSpeakerOverlapBridge' });

let warnedModelUnavailable = false;

function warnUnavailableOnce(reason: string): void {
  if (warnedModelUnavailable) return;
  warnedModelUnavailable = true;
  log.warn({ reason }, 'Multi-speaker diarizer disabled: speaker model unavailable');
}

interface RustMultiSpeakerFrame {
  readonly activeSpeaker: string;
  readonly secondarySpeaker?: string | null;
  readonly overlapDetected: boolean;
  readonly confidence: number;
  readonly speakerCount: number;
}

interface RustMultiSpeakerDiarizerLike {
  readonly enrollNamed: (label: string, pcmF32: Float32Array) => boolean;
  readonly processWindow: (pcmF32: Float32Array) => RustMultiSpeakerFrame;
  readonly reset: () => void;
  readonly usingOnnx?: boolean;
  readonly isUsingOnnx?: () => boolean;
}

export interface NativeMultiSpeakerModule {
  readonly NativeMultiSpeakerDiarizer?: new (
    assignThreshold?: number,
    onnxModelPath?: string
  ) => RustMultiSpeakerDiarizerLike;
}

function diarizerUsingOnnx(
  diarizer: RustMultiSpeakerDiarizerLike,
  requireSignal: boolean
): boolean {
  if (typeof diarizer.usingOnnx === 'boolean') return diarizer.usingOnnx;
  if (typeof diarizer.isUsingOnnx === 'function') return diarizer.isUsingOnnx();
  return !requireSignal;
}

function createFromNativeModule(
  modelPath: string,
  nativeModule?: NativeMultiSpeakerModule
): MultiSpeakerOverlapTracker | null {
  try {
    const mod = nativeModule ?? (require('@ferni/perf') as NativeMultiSpeakerModule);
    if (typeof mod.NativeMultiSpeakerDiarizer !== 'function') {
      warnUnavailableOnce('NativeMultiSpeakerDiarizer unavailable in @ferni/perf');
      return null;
    }
    const instance = new mod.NativeMultiSpeakerDiarizer(undefined, modelPath);
    if (!diarizerUsingOnnx(instance, true)) {
      warnUnavailableOnce('NativeMultiSpeakerDiarizer fell back to DSP (ONNX failed to load)');
      return null;
    }
    return createMultiSpeakerOverlapTracker(instance);
  } catch (err) {
    warnUnavailableOnce(`failed to load NativeMultiSpeakerDiarizer: ${String(err)}`);
    return null;
  }
}

export interface OverlapStepResult {
  readonly frame: RustMultiSpeakerFrame;
  readonly roomCue: string | null;
  readonly secondSpeakerDetected: boolean;
}

export interface MultiSpeakerOverlapTracker {
  readonly enrollSpeaker: (label: string, pcmF32: Float32Array) => boolean;
  readonly observeAudioWindow: (pcmF32: Float32Array) => OverlapStepResult;
  readonly reset: () => void;
}

/** Format a natural LLM room-awareness cue from a 4-speaker AOSC diarization frame. */
function formatOverlapRoomCue(frame: RustMultiSpeakerFrame): string | null {
  if (frame.overlapDetected && frame.secondarySpeaker) {
    return `Multi-speaker overlap on shared mic: ${frame.activeSpeaker} and ${frame.secondarySpeaker} spoke together — acknowledge the shared room moment warmly without losing track of who asked what.`;
  }
  if (frame.speakerCount >= 2 && frame.activeSpeaker !== 'UNKNOWN') {
    return `Active shared-mic speaker (${frame.speakerCount} voices in room): ${frame.activeSpeaker}.`;
  }
  return null;
}

/**
 * Create a per-session 4-speaker AOSC & overlap tracker backed by Rust `NativeMultiSpeakerDiarizer`.
 */
function createMultiSpeakerOverlapTracker(
  diarizer: RustMultiSpeakerDiarizerLike
): MultiSpeakerOverlapTracker {
  return {
    enrollSpeaker(label: string, pcmF32: Float32Array): boolean {
      return diarizer.enrollNamed(label, pcmF32);
    },

    observeAudioWindow(pcmF32: Float32Array): OverlapStepResult {
      const frame = diarizer.processWindow(pcmF32);
      const secondSpeakerDetected =
        frame.overlapDetected ||
        (frame.speakerCount >= 2 &&
          frame.activeSpeaker !== 'UNKNOWN' &&
          frame.activeSpeaker !== 'SPEAKER_00');
      return { frame, roomCue: formatOverlapRoomCue(frame), secondSpeakerDetected };
    },

    reset(): void {
      diarizer.reset();
    },
  };
}

/** Read the most recent audio window out of a circular ring buffer. */
export function readRingWindow(
  ring: Float32Array,
  writePos: number,
  filled: number,
  maxSamples: number
): Float32Array {
  const ringLen = ring.length;
  const count = Math.min(filled, maxSamples);
  const out = new Float32Array(count);
  if (count === 0) return out;
  const start = (writePos - count + ringLen) % ringLen;
  if (start + count <= ringLen) out.set(ring.subarray(start, start + count));
  else {
    const firstPart = ringLen - start;
    out.set(ring.subarray(start), 0);
    out.set(ring.subarray(0, count - firstPart), firstPart);
  }
  return out;
}

/** True when a tracker exists and 600 ms have passed since its last overlap step. */
export function overlapStepDue(
  tracker: MultiSpeakerOverlapTracker | null,
  nowMs: number,
  state: { lastOverlapAt: number }
): tracker is MultiSpeakerOverlapTracker {
  return tracker !== null && nowMs - state.lastOverlapAt >= 600;
}

/** Throttled 600 ms overlap-diarizer step; returns the step result only when due. */
export function stepThrottledOverlap(
  tracker: MultiSpeakerOverlapTracker | null,
  readWindow: () => Float32Array,
  nowMs: number,
  state: { lastOverlapAt: number }
): OverlapStepResult | null {
  if (!overlapStepDue(tracker, nowMs, state)) return null;
  state.lastOverlapAt = nowMs;
  return tracker.observeAudioWindow(readWindow());
}

/** Format the active single-mic speaker attribution cue for the LLM. */
export function formatRoomSpeakerCue(speaker: {
  readonly label: string;
  readonly isOwner: boolean;
  readonly confidence: number;
  readonly source: 'owner_verified' | 'gallery_match' | 'household_match' | 'unrecognized_guest';
}): string {
  const pct = Math.round(speaker.confidence * 100);
  if (speaker.isOwner) return `${speaker.label} (account owner) is speaking.`;
  if (speaker.source === 'gallery_match' || speaker.source === 'household_match') {
    return `Voiceprint match: ${speaker.label} (${pct}% confidence) is speaking on the shared mic — address them naturally, do not overwrite the account owner's profile, and require the account owner before sending messages or placing calls.`;
  }
  return "A second unrecognized voice is speaking on the shared mic (not the account owner) — acknowledge naturally if appropriate, do not overwrite the account owner's profile, and require the account owner before sending messages or placing calls.";
}

/**
 * Synchronously instantiate a 4-speaker AOSC overlap tracker from an injected test diarizer
 * or from the speaker-embedding worker's already-settled per-process verification cache.
 * Never hashes the model file on the main thread; returns `null` and warns once per process
 * when the model config is invalid, unavailable, or the native diarizer fell back to DSP.
 */
export function tryCreateNativeMultiSpeakerTracker(
  injected?: RustMultiSpeakerDiarizerLike,
  env: Env = process.env,
  nativeModule?: NativeMultiSpeakerModule
): MultiSpeakerOverlapTracker | null {
  if (injected) {
    if (!diarizerUsingOnnx(injected, false)) {
      warnUnavailableOnce('NativeMultiSpeakerDiarizer fell back to DSP (ONNX failed to load)');
      return null;
    }
    return createMultiSpeakerOverlapTracker(injected);
  }
  const configError = checkSpeakerModelConfig(env);
  if (configError) {
    warnUnavailableOnce(configError);
    return null;
  }
  const cached = getCachedVerifiedSpeakerModel();
  if (!cached) return null;
  if (!cached.ok) {
    warnUnavailableOnce(cached.reason);
    return null;
  }
  if (cached.path !== env.SPEAKER_MODEL_PATH?.trim()) return null;
  return createFromNativeModule(cached.path, nativeModule);
}

/**
 * Verify the ECAPA speaker model once per process off the main thread via
 * `speaker-embedding-worker`, then instantiate `NativeMultiSpeakerDiarizer` if ONNX loaded.
 */
export async function tryCreateNativeMultiSpeakerTrackerAsync(
  env: Env = process.env,
  nativeModule?: NativeMultiSpeakerModule
): Promise<MultiSpeakerOverlapTracker | null> {
  const configError = checkSpeakerModelConfig(env);
  if (configError) {
    warnUnavailableOnce(configError);
    return null;
  }
  const verified = await getVerifiedSpeakerModel();
  if (!verified.ok) {
    warnUnavailableOnce(verified.reason);
    return null;
  }
  return createFromNativeModule(verified.path, nativeModule);
}
