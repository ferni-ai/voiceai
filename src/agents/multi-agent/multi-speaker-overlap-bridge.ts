/**
 * Live Multi-Speaker 4-Slot AOSC & Simultaneous Overlap Bridge (Frontier v14).
 *
 * Bridges Rust `NativeMultiSpeakerDiarizer` (`apps/rust-perf/src/multi_speaker_diarizer.rs`)
 * into shared-mic multi-party rooms:
 * - Tracks up to 4 concurrent/switching speakers (`SPEAKER_00..03` or enrolled voiceprints).
 * - Detects simultaneous multi-speaker overlap (e.g., two family members laughing or speaking
 *   at once) and formats a concise conversational room-awareness cue for the LLM.
 *
 * @module agents/multi-agent/multi-speaker-overlap-bridge
 */

import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import type { Env } from '../../config/env-flag.js';
// eslint-disable-next-line no-restricted-imports -- ESM NodeNext has no path aliases
import { PINNED_SPEAKER_MODEL_SHA256 } from '../../services/voice/speaker-embedding-worker.js';
import { createLogger } from '../../utils/safe-logger.js';

const require = createRequire(import.meta.url);
const log = createLogger({ module: 'MultiSpeakerOverlapBridge' });

let warnedModelUnavailable = false;
const verifiedModelShaCache = new Map<string, boolean>();

function warnModelUnavailableOnce(reason: string): void {
  if (warnedModelUnavailable) return;
  warnedModelUnavailable = true;
  log.warn({ reason }, 'MULTI_SPEAKER_DIARIZER_MODEL_UNAVAILABLE');
}

/** Test helper: reset the once-per-process diarizer warning latch. */
export function resetMultiSpeakerDiarizerWarningForTests(): void {
  warnedModelUnavailable = false;
}

function resolveVerifiedSpeakerModelPath(
  env: Env
): { readonly modelPath: string } | { readonly reason: string } {
  const modelPath = env.SPEAKER_MODEL_PATH?.trim();
  if (!modelPath) return { reason: 'SPEAKER_MODEL_PATH is not set' };
  if (!existsSync(modelPath)) return { reason: `no model file at ${modelPath}` };
  const expectedSha = (
    env.SPEAKER_MODEL_SHA256 ??
    env.SPEAKER_MODEL_SHA ??
    PINNED_SPEAKER_MODEL_SHA256
  )
    .trim()
    .toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(expectedSha)) {
    return { reason: 'SPEAKER_MODEL_SHA256 is not a sha256' };
  }
  const cacheKey = `${modelPath}\0${expectedSha}`;
  let verified = verifiedModelShaCache.get(cacheKey);
  if (verified === undefined) {
    const actual = createHash('sha256').update(readFileSync(modelPath)).digest('hex');
    verified = actual === expectedSha;
    verifiedModelShaCache.set(cacheKey, verified);
  }
  if (!verified) return { reason: `speaker model sha256 mismatch for ${modelPath}` };
  return { modelPath };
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

/** Throttled 600 ms overlap-diarizer step; returns the step result only when due. */
export function stepThrottledOverlap(
  tracker: MultiSpeakerOverlapTracker | null,
  readWindow: () => Float32Array,
  nowMs: number,
  state: { lastOverlapAt: number }
): OverlapStepResult | null {
  if (!tracker || nowMs - state.lastOverlapAt < 600) return null;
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

/** Instantiate a 4-speaker AOSC overlap tracker backed by the verified ECAPA ONNX model. */
export function tryCreateNativeMultiSpeakerTracker(
  injected?: RustMultiSpeakerDiarizerLike,
  env: Env = process.env
): MultiSpeakerOverlapTracker | null {
  if (injected) return createMultiSpeakerOverlapTracker(injected);
  const resolved = resolveVerifiedSpeakerModelPath(env);
  if ('reason' in resolved) {
    warnModelUnavailableOnce(resolved.reason);
    return null;
  }
  try {
    const mod = require('@ferni/perf') as {
      NativeMultiSpeakerDiarizer?: new (
        assignThreshold?: number | null,
        onnxModelPath?: string | null
      ) => RustMultiSpeakerDiarizerLike;
      NativeSpeakerVerifier?: new (
        minEnrollMs?: number | null,
        secondaryThreshold?: number | null,
        onnxModelPath?: string | null
      ) => { scoreFrame: (samples: Int16Array) => { usingOnnx: boolean } };
    };
    if (typeof mod.NativeMultiSpeakerDiarizer !== 'function') {
      warnModelUnavailableOnce('NativeMultiSpeakerDiarizer binding unavailable');
      return null;
    }
    if (typeof mod.NativeSpeakerVerifier === 'function') {
      const probe = new mod.NativeSpeakerVerifier(2000, 0.62, resolved.modelPath);
      if (!probe.scoreFrame(new Int16Array(512)).usingOnnx) {
        warnModelUnavailableOnce(`ONNX speaker model failed to load: ${resolved.modelPath}`);
        return null;
      }
    }
    return createMultiSpeakerOverlapTracker(
      new mod.NativeMultiSpeakerDiarizer(undefined, resolved.modelPath)
    );
  } catch (error) {
    warnModelUnavailableOnce(`native diarizer unavailable: ${String(error)}`);
    return null;
  }
}
