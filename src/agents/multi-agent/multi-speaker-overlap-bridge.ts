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
import { existsSync, readFileSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import type { Env } from '../../config/env-flag.js';
// eslint-disable-next-line no-restricted-imports -- ESM NodeNext has no path aliases
import { PINNED_SPEAKER_MODEL_SHA256 } from '../../services/voice/speaker-embedding-worker.js';
import { createLogger } from '../../utils/safe-logger.js';

const require = createRequire(import.meta.url);
const log = createLogger({ module: 'MultiSpeakerOverlapBridge' });
let modelLoadWarned = false;
const verifiedModelShaCache = new Map<string, string>();

function warnModelUnavailableOnce(reason: string, details?: Record<string, unknown>): void {
  if (modelLoadWarned) return;
  modelLoadWarned = true;
  log.warn({ reason, ...details }, 'MULTI_SPEAKER_DIARIZER_MODEL_UNAVAILABLE');
}

function resolveVerifiedSpeakerModelPath(env: Env = process.env): string | null {
  const modelPath = env.SPEAKER_MODEL_PATH?.trim();
  if (!modelPath) {
    warnModelUnavailableOnce('SPEAKER_MODEL_PATH is not set');
    return null;
  }
  const expectedSha = (
    env.SPEAKER_MODEL_SHA256 ??
    env.SPEAKER_MODEL_SHA ??
    PINNED_SPEAKER_MODEL_SHA256
  )
    .trim()
    .toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(expectedSha)) {
    warnModelUnavailableOnce('SPEAKER_MODEL_SHA256 is not a sha256', { modelPath });
    return null;
  }
  if (!existsSync(modelPath)) {
    warnModelUnavailableOnce('SPEAKER_MODEL_PATH does not exist', { modelPath });
    return null;
  }
  let actualSha: string;
  try {
    const st = statSync(modelPath);
    const cacheKey = `${modelPath}:${st.size}:${st.mtimeMs}`;
    const cached = verifiedModelShaCache.get(cacheKey);
    if (cached) {
      actualSha = cached;
    } else {
      actualSha = createHash('sha256').update(readFileSync(modelPath)).digest('hex');
      verifiedModelShaCache.set(cacheKey, actualSha);
    }
  } catch (err) {
    warnModelUnavailableOnce('failed to read speaker model', {
      modelPath,
      error: err instanceof Error ? err.message : String(err),
    });
    return null;
  }
  if (actualSha !== expectedSha) {
    warnModelUnavailableOnce('speaker model sha256 mismatch', {
      modelPath,
      actualSha,
      expectedSha,
    });
    return null;
  }
  return modelPath;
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

/** Instantiate a 4-speaker AOSC overlap tracker (native Rust when verified ECAPA model is available, or injected diarizer). */
export function tryCreateNativeMultiSpeakerTracker(
  injected?: RustMultiSpeakerDiarizerLike,
  env: Env = process.env
): MultiSpeakerOverlapTracker | null {
  if (injected) return createMultiSpeakerOverlapTracker(injected);
  const modelPath = resolveVerifiedSpeakerModelPath(env);
  if (!modelPath) return null;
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
      warnModelUnavailableOnce('NativeMultiSpeakerDiarizer unavailable in @ferni/perf');
      return null;
    }
    if (typeof mod.NativeSpeakerVerifier === 'function') {
      const probe = new mod.NativeSpeakerVerifier(null, null, modelPath);
      if (!probe.scoreFrame(new Int16Array(512)).usingOnnx) {
        warnModelUnavailableOnce('native speaker ONNX model failed to load', { modelPath });
        return null;
      }
    }
    return createMultiSpeakerOverlapTracker(new mod.NativeMultiSpeakerDiarizer(null, modelPath));
  } catch (err) {
    warnModelUnavailableOnce('failed to load native multi-speaker diarizer', {
      modelPath,
      error: err instanceof Error ? err.message : String(err),
    });
    return null;
  }
}
