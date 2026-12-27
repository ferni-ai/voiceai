/**
 * Speculative Sonic-3 Pre-Generation Coordinator (`SPECULATIVE_SONIC_PREGEN`).
 *
 * Pairs LiveKit Agents' native `preemptiveGeneration: { enabled: true, preemptiveTts: true }`
 * (which already buffers pre-synthesized Sonic-3 TTS audio internally until speech authorization)
 * with:
 * 1. Setup-clause & short-fragment gating so premature `pre_tighten` / speculative onset never
 *    arms on trailing-tag clauses (`"...onto my keyboard."` -> `"Again."`).
 * 2. Zero-latency 8 ms onset de-click polish inside `DuplexMixerOutput.captureFrame()` on the
 *    first frame of a committed speculative Sonic-3 reply — **never** holding or stalling
 *    already-authorized frames (preserving exact `AudioOutput.pendingPlayoutSegments`).
 * 3. Deterministic HIT / MISS / lead-time telemetry (`SPECULATIVE_SONIC_HIT` / `_MISS`).
 *
 * 100% of Cartesia Sonic-3 SSML, `PostTTSTransform`, and `CrisisGate` remain intact.
 *
 * @module agents/multi-agent/speculative-sonic-pregen
 */

import { AudioFrame } from '@livekit/rtc-node';
import { flagOn, type Env } from '../../config/env-flag.js';
import { createLogger } from '../../utils/safe-logger.js';
import { isTrailingTagSetupClause } from './human-micro-speech.js';

const log = createLogger({ module: 'SpeculativeSonicPregen' });

const DECLICK_RAMP_MS = 8;
const MIN_OVERLAP_RATIO = 0.72;
const MIN_DRAFT_WORDS = 4;
const MAX_STAGED_FRAMES = 60; // 1.2 s @ 20 ms/frame

interface SpeculativeSonicState {
  armed: boolean;
  draftTranscript: string;
  armedAtMs: number;
  polishNextFrame: boolean;
  stagedFrames: AudioFrame[];
}

const statesBySession = new Map<string, SpeculativeSonicState>();

export function speculativeSonicPregenOn(env: Env = process.env): boolean {
  return flagOn('SPECULATIVE_SONIC_PREGEN', env);
}

function getOrCreateState(sessionId: string): SpeculativeSonicState {
  let state = statesBySession.get(sessionId);
  if (!state) {
    state = {
      armed: false,
      draftTranscript: '',
      armedAtMs: 0,
      polishNextFrame: false,
      stagedFrames: [],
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

/** Mark speculative Sonic-3 pre-gen armed on a stable casual interim before `isFinal`. */
export function armSpeculativeSonicTurn(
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
  state.polishNextFrame = false;
  state.stagedFrames = [];
  return true;
}

/** v26: Stage a pre-synthesized Sonic-3.6 PCM frame isolated from live WebRTC playout. */
export function stageSpeculativePcmFrame(sessionId: string, frame: AudioFrame): number {
  const state = statesBySession.get(sessionId);
  if (!state || !state.armed) return 0;
  if (state.stagedFrames.length >= MAX_STAGED_FRAMES) {
    state.stagedFrames.shift();
  }
  state.stagedFrames.push(frame);
  return state.stagedFrames.length;
}

/** v26: Commit staged Sonic-3.6 PCM frames with 8 ms click-free onset fade, clearing staging. */
export function commitSpeculativePcmFrames(sessionId: string): AudioFrame[] {
  const state = statesBySession.get(sessionId);
  if (!state || state.stagedFrames.length === 0) return [];
  const frames = state.stagedFrames;
  state.stagedFrames = [];
  frames[0] = applyDeclickFadeIn(frames[0]);
  return frames;
}

/** v26: Silently drop staged speculative frames with 0 audio leaked to WebRTC. */
export function abortSpeculativePcmFrames(sessionId: string): number {
  const state = statesBySession.get(sessionId);
  if (!state) return 0;
  const dropped = state.stagedFrames.length;
  state.stagedFrames = [];
  state.armed = false;
  state.draftTranscript = '';
  state.polishNextFrame = false;
  return dropped;
}

/**
 * Resolve speculative Sonic-3 readiness when `isFinal` arrives:
 * - HIT (`overlap >= 0.72`): marks the next outbound Sonic-3 frame for zero-latency 8 ms de-click
 *   polish and logs the measured pre-gen lead time.
 * - MISS: clears armed state cleanly (LiveKit cancels/restarts its internal preemptive reply).
 */
export function resolveSpeculativeSonicCommit(
  sessionId: string,
  finalTranscript: string,
  nowMs = Date.now()
): { readonly outcome: 'hit' | 'miss' | 'idle'; readonly leadMs: number } {
  const state = statesBySession.get(sessionId);
  if (!state || !state.armed) {
    return { outcome: 'idle', leadMs: 0 };
  }
  const leadMs = Math.max(0, Math.min(1500, Math.round(nowMs - state.armedAtMs)));
  const overlap = transcriptOverlapRatio(state.draftTranscript, finalTranscript);
  state.armed = false;
  state.draftTranscript = '';

  if (overlap < MIN_OVERLAP_RATIO) {
    state.polishNextFrame = false;
    state.stagedFrames = [];
    log.debug({ sessionId, overlap, leadMs }, 'SPECULATIVE_SONIC_MISS');
    return { outcome: 'miss', leadMs };
  }

  state.polishNextFrame = true;
  log.info({ sessionId, overlap, leadMs }, 'SPECULATIVE_SONIC_HIT');
  return { outcome: 'hit', leadMs };
}

/**
 * Zero-latency first-frame onset polish inside `DuplexMixerOutput.captureFrame()`.
 * Never blocks, holds, or drops frames — returns immediately in O(rampSamples) when armed.
 */
export function polishSpeculativeSonicOnset(
  sessionId: string | undefined,
  frame: AudioFrame
): AudioFrame {
  if (!sessionId) return frame;
  const state = statesBySession.get(sessionId);
  if (!state || !state.polishNextFrame) return frame;
  state.polishNextFrame = false;
  return applyDeclickFadeIn(frame);
}

/** Clear speculative Sonic-3 state on barge-in flush or session teardown. */
export function resetSpeculativeSonicTurn(
  sessionId: string | undefined,
  removeSession = false
): void {
  if (!sessionId) return;
  const state = statesBySession.get(sessionId);
  if (state) {
    state.armed = false;
    state.draftTranscript = '';
    state.polishNextFrame = false;
    state.stagedFrames = [];
  }
  if (removeSession) statesBySession.delete(sessionId);
}
