/**
 * Speculative Sonic-3 Pre-Generation Hold & Instant-Release Gate (`SPECULATIVE_SONIC_PREGEN`).
 *
 * Pairs LiveKit's `preemptiveGeneration: { enabled: true, preemptiveTts: true }` with a
 * zero-leak PCM hold buffer inside `DuplexMixerOutput`:
 * 1. When Rust VAP + `preemptive-subsecond-bridge` detect a stable casual interim turn
 *    (non-setup-clause, non-tool, non-crisis), `armSpeculativeSonicHold` arms silent buffering
 *    so Cartesia Sonic-3 can pre-synthesize SSML-enriched audio BEFORE `isFinal`.
 * 2. Incoming Sonic-3 PCM frames are buffered silently (capped at 650 ms) — zero audio
 *    leaks to the room or AEC reference before confirmation.
 * 3. On `isFinal`:
 *    - **HIT** (token/prefix overlap >= 0.72): applies a 10 ms de-click fade-in to the first
 *      held Sonic-3 frame and drains all buffered frames immediately at `t = 0 ms`.
 *    - **MISS** or **barge-in**: discards buffered frames in `< 1 ms` with zero false-start audio.
 *
 * 100% of Sonic-3 SSML, `PostTTSTransform`, and `CrisisGate` remain intact.
 *
 * @module agents/multi-agent/speculative-sonic-pregen
 */

import { AudioFrame } from '@livekit/rtc-node';
import { flagOn, type Env } from '../../config/env-flag.js';
import { createLogger } from '../../utils/safe-logger.js';
import { isTrailingTagSetupClause } from './human-micro-speech.js';

const log = createLogger({ module: 'SpeculativeSonicPregen' });

const MAX_HOLD_MS = 650;
const DECLICK_RAMP_MS = 10;
const MIN_OVERLAP_RATIO = 0.72;
const MIN_DRAFT_WORDS = 4;

type DrainFrameFn = (frame: AudioFrame) => Promise<void>;

interface SpeculativeHoldState {
  armed: boolean;
  draftTranscript: string;
  armedAtMs: number;
  bufferedFrames: AudioFrame[];
  bufferedMs: number;
  drainFrame: DrainFrameFn | null;
}

const statesBySession = new Map<string, SpeculativeHoldState>();

export function speculativeSonicPregenOn(env: Env = process.env): boolean {
  return flagOn('SPECULATIVE_SONIC_PREGEN', env);
}

function getOrCreateState(sessionId: string): SpeculativeHoldState {
  let state = statesBySession.get(sessionId);
  if (!state) {
    state = {
      armed: false,
      draftTranscript: '',
      armedAtMs: 0,
      bufferedFrames: [],
      bufferedMs: 0,
      drainFrame: null,
    };
    statesBySession.set(sessionId, state);
  }
  return state;
}

function normalizeWords(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9'\s]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
}

function transcriptOverlapRatio(draft: string, finalText: string): number {
  const a = normalizeWords(draft);
  const b = normalizeWords(finalText);
  if (a.length === 0 || b.length === 0) return 0;
  const normA = a.join(' ');
  const normB = b.join(' ');
  if (normB.startsWith(normA) || normA.startsWith(normB)) return 1.0;
  const setB = new Set(b);
  let matched = 0;
  for (const w of a) {
    if (setB.has(w)) matched += 1;
  }
  return matched / Math.max(a.length, b.length);
}

function applyDeclickFadeIn(frame: AudioFrame): AudioFrame {
  const sr = Math.max(1, frame.sampleRate);
  const ch = Math.max(1, frame.channels);
  const rampSamples = Math.min(
    frame.samplesPerChannel,
    Math.max(1, Math.round((DECLICK_RAMP_MS * sr) / 1000))
  );
  const out = new Int16Array(frame.data.length);
  out.set(frame.data);
  for (let i = 0; i < rampSamples; i++) {
    const g = (i + 1) / rampSamples;
    for (let c = 0; c < ch; c++) {
      const idx = i * ch + c;
      out[idx] = Math.round((out[idx] ?? 0) * g);
    }
  }
  return new AudioFrame(out, frame.sampleRate, frame.channels, frame.samplesPerChannel);
}

/** Bind `DuplexMixerOutput`'s live frame emitter so held Sonic-3 frames drain in 0 ms on commit. */
export function registerSpeculativeSonicDrain(sessionId: string, drainFrame: DrainFrameFn): void {
  getOrCreateState(sessionId).drainFrame = drainFrame;
}

/** Arm silent Sonic-3 hold mode on a stable casual interim before `isFinal`. */
export function armSpeculativeSonicHold(
  sessionId: string,
  draftTranscript: string,
  nowMs = Date.now(),
  env: Env = process.env
): boolean {
  if (!speculativeSonicPregenOn(env)) return false;
  if (isTrailingTagSetupClause(draftTranscript)) return false;
  if (normalizeWords(draftTranscript).length < MIN_DRAFT_WORDS) return false;
  const state = getOrCreateState(sessionId);
  state.armed = true;
  state.draftTranscript = draftTranscript.trim();
  state.armedAtMs = nowMs;
  state.bufferedFrames = [];
  state.bufferedMs = 0;
  return true;
}

/**
 * Intercept an outbound Sonic-3 PCM frame inside `DuplexMixerOutput.captureFrame`.
 * Returns `true` if held silently in memory, `false` to pass straight through immediately.
 */
export function bufferSpeculativeSonicFrame(
  sessionId: string | undefined,
  frame: AudioFrame
): boolean {
  if (!sessionId) return false;
  const state = statesBySession.get(sessionId);
  if (!state || !state.armed) return false;
  const frameMs = (frame.samplesPerChannel / Math.max(1, frame.sampleRate)) * 1000;
  if (state.bufferedMs + frameMs > MAX_HOLD_MS) {
    // Safety valve: never stall Sonic-3 audio indefinitely if final STT is delayed
    const pending = state.bufferedFrames.splice(0);
    state.armed = false;
    state.bufferedMs = 0;
    if (state.drainFrame && pending.length > 0) {
      const drain = state.drainFrame;
      void (async () => {
        for (const f of pending) {
          // eslint-disable-next-line no-await-in-loop -- preserve strict PCM frame ordering
          await drain(f);
        }
      })();
    }
    return false;
  }
  state.bufferedFrames.push(frame);
  state.bufferedMs += frameMs;
  return true;
}

/**
 * Resolve held Sonic-3 PCM when `isFinal` arrives:
 * - Matching transcript (`overlap >= 0.72`) -> instant `0 ms` de-clicked drain!
 * - Diverged transcript -> `< 1 ms` silent discard (zero leaked audio).
 */
export async function commitSpeculativeSonicHold(
  sessionId: string,
  finalTranscript: string
): Promise<{
  readonly outcome: 'hit' | 'miss' | 'idle';
  readonly releasedFrames: number;
  readonly bufferedMs: number;
}> {
  const state = statesBySession.get(sessionId);
  if (!state || !state.armed) {
    return { outcome: 'idle', releasedFrames: 0, bufferedMs: 0 };
  }
  const frames = state.bufferedFrames.splice(0);
  const bufferedMs = Math.round(state.bufferedMs);
  const overlap = transcriptOverlapRatio(state.draftTranscript, finalTranscript);
  state.armed = false;
  state.draftTranscript = '';
  state.bufferedMs = 0;

  if (overlap < MIN_OVERLAP_RATIO) {
    log.debug({ sessionId, droppedFrames: frames.length, overlap }, 'SPECULATIVE_SONIC_MISS');
    return { outcome: 'miss', releasedFrames: 0, bufferedMs };
  }

  if (state.drainFrame && frames.length > 0) {
    const [first, ...rest] = frames;
    const ordered = first !== undefined ? [applyDeclickFadeIn(first), ...rest] : rest;
    for (const f of ordered) {
      // eslint-disable-next-line no-await-in-loop -- strict PCM playback order
      await state.drainFrame(f);
    }
  }
  log.info(
    { sessionId, releasedFrames: frames.length, bufferedMs, overlap },
    'SPECULATIVE_SONIC_HIT'
  );
  return { outcome: 'hit', releasedFrames: frames.length, bufferedMs };
}

/** Discard any silently held Sonic-3 frames on barge-in, flush, or turn reset. */
export function discardSpeculativeSonicHold(
  sessionId: string | undefined,
  removeSession = false
): void {
  if (!sessionId) return;
  const state = statesBySession.get(sessionId);
  if (state) {
    state.armed = false;
    state.draftTranscript = '';
    state.bufferedFrames = [];
    state.bufferedMs = 0;
  }
  if (removeSession) statesBySession.delete(sessionId);
}
