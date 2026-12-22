/**
 * Living Voice Rhythm, Speculative VAP Pre-Gen & Micro-Breath Presence (`HUMAN_TURN_RHYTHM`).
 *
 * Attacks the two biggest gaps separating voice AI from real human conversation:
 * 1. Turn length: tracks caller vs. agent word-count EMA and nudges Ferni out of 60-word
 *    monologues into crisp, natural 12-24 word human volley bursts during casual back-and-forth.
 * 2. Turn gap: arms speculative pre-generation tracking when Rust VAP predicts turn-end
 *    probability >= 0.72 with stable interim words, and synthesizes an organic 110 ms
 *    micro-inhale PCM cue (via Rust `synthesizeSoftInhalePcm` with identical TS fallback)
 *    so there is never sterile digital dead-air before first audio.
 *
 * @module agents/multi-agent/living-voice-rhythm
 */

import { flagOn, type Env } from '../../config/env-flag.js';
import { createLogger } from '../../utils/safe-logger.js';
import { lengthLearned } from '../personas/turn-length.js';
import { setSessionRhythmCue } from './frontier-voice-runtime.js';
import type { LiveCallBehaviorsInput } from './live-call-behaviors.js';

const log = createLogger({ module: 'LivingVoiceRhythm' });

export function humanTurnRhythmOn(env: Env = process.env): boolean {
  return flagOn('HUMAN_TURN_RHYTHM', env);
}

const VAP_SPECULATIVE_THRESHOLD = 0.72;
const MIN_SPECULATIVE_WORDS = 3;
const LONG_REPLY_WORD_THRESHOLD = 32;
const SHORT_CALLER_WORD_THRESHOLD = 18;

interface SpeculativeVapSnapshot {
  readonly armed: boolean;
  readonly armedAtMs: number | null;
  readonly draftTranscript: string;
  readonly hits: number;
  readonly cancels: number;
  readonly lastSavedMs: number;
}

interface RhythmState {
  callerWordsEma: number;
  agentWordsEma: number;
  turnCount: number;
  armed: boolean;
  armedAtMs: number | null;
  draftTranscript: string;
  hits: number;
  cancels: number;
  lastSavedMs: number;
}

const statesBySessionId = new Map<string, RhythmState>();

function countWords(text: string): number {
  const trimmed = text.trim();
  return trimmed ? trimmed.split(/\s+/).length : 0;
}

function updateRhythmCue(sessionId: string, state: RhythmState): void {
  // When SPECULATIVE_PREWARM_ACTUATOR owns the per-turn micro-speech/delight rhythm slot,
  // don't overwrite or clear it on conversation_item_added.
  if (flagOn('SPECULATIVE_PREWARM_ACTUATOR')) return;
  if (state.agentWordsEma >= LONG_REPLY_WORD_THRESHOLD) {
    setSessionRhythmCue(
      sessionId,
      'Your last reply ran long — answer in 1 to 2 crisp, natural sentences (~12 to 22 words) and leave space for back-and-forth.'
    );
  } else if (
    !lengthLearned() &&
    state.turnCount >= 1 &&
    state.callerWordsEma <= SHORT_CALLER_WORD_THRESHOLD
  ) {
    setSessionRhythmCue(
      sessionId,
      'Match their quick conversational rhythm — keep your next reply tight, warm, and punchy (~10 to 20 words) unless they ask for detail.'
    );
  } else {
    setSessionRhythmCue(sessionId, null);
  }
}

/** Record a completed caller or agent turn to adapt conversational volley rhythm. */
function recordRhythmTurn(sessionId: string, role: 'user' | 'assistant', text: string): void {
  const state = statesBySessionId.get(sessionId);
  if (!state) return;
  const words = countWords(text);
  if (words === 0) return;

  if (role === 'user') {
    state.callerWordsEma = state.turnCount === 0 ? words : state.callerWordsEma * 0.6 + words * 0.4;
    state.turnCount += 1;
  } else {
    state.agentWordsEma =
      state.agentWordsEma === 0 ? words : state.agentWordsEma * 0.55 + words * 0.45;
  }
  updateRhythmCue(sessionId, state);
}

/**
 * Feed live Rust VAP turn-end probability + interim transcript to arm/cancel speculative pre-gen.
 * Returns `'armed'`, `'cancelled'`, or `'noop'`.
 */
export function observeSpeculativeVap(
  sessionId: string,
  ev: {
    readonly endOfTurnProb: number;
    readonly interimTranscript: string;
    readonly nowMs: number;
  }
): 'armed' | 'cancelled' | 'noop' {
  const state = statesBySessionId.get(sessionId);
  if (!state) return 'noop';
  const words = countWords(ev.interimTranscript);

  if (
    !state.armed &&
    ev.endOfTurnProb >= VAP_SPECULATIVE_THRESHOLD &&
    words >= MIN_SPECULATIVE_WORDS
  ) {
    state.armed = true;
    state.armedAtMs = ev.nowMs;
    state.draftTranscript = ev.interimTranscript.trim();
    log.debug({ sessionId, prob: ev.endOfTurnProb, words }, 'VAP_PREGEN_ARMED');
    return 'armed';
  }

  if (state.armed && ev.endOfTurnProb < 0.45) {
    state.armed = false;
    state.armedAtMs = null;
    state.draftTranscript = '';
    state.cancels += 1;
    log.debug({ sessionId, cancels: state.cancels }, 'VAP_PREGEN_CANCEL');
    return 'cancelled';
  }
  return 'noop';
}

/** Commit speculative pre-gen when final STT lands and compute latency saved in ms. */
export function commitSpeculativeVap(
  sessionId: string,
  finalTranscript: string,
  nowMs: number
): number {
  const state = statesBySessionId.get(sessionId);
  if (!state || !state.armed || state.armedAtMs === null) return 0;
  const normDraft = state.draftTranscript.toLowerCase();
  const normFinal = finalTranscript.trim().toLowerCase();
  const overlap = normFinal.startsWith(normDraft) || normDraft.startsWith(normFinal);
  const savedMs = overlap ? Math.max(0, Math.min(800, nowMs - state.armedAtMs)) : 0;
  state.armed = false;
  state.armedAtMs = null;
  state.draftTranscript = '';
  if (overlap) {
    state.hits += 1;
    state.lastSavedMs = savedMs;
    log.info({ sessionId, savedMs, hits: state.hits }, 'VAP_PREGEN_HIT');
  } else {
    state.cancels += 1;
  }
  return savedMs;
}

/** Snapshot speculative VAP pre-gen metrics for telemetry/tests. */
export function getSpeculativeVapSnapshot(sessionId: string): SpeculativeVapSnapshot | null {
  const s = statesBySessionId.get(sessionId);
  if (!s) return null;
  return {
    armed: s.armed,
    armedAtMs: s.armedAtMs,
    draftTranscript: s.draftTranscript,
    hits: s.hits,
    cancels: s.cancels,
    lastSavedMs: s.lastSavedMs,
  };
}

/**
 * Synthesize an organic, zero-click soft inhale PCM cue (`80-160 ms`) matching Rust
 * `synthesize_soft_inhale_pcm` for smooth dead-air elimination before first TTS audio.
 */
export function synthesizeSoftInhaleFallback(
  sampleRate: number,
  durationMs = 110,
  gain = 0.06,
  seed = 17
): Int16Array {
  const sr = Math.max(8000, sampleRate);
  const dur = Math.max(40, Math.min(260, durationMs));
  const n = Math.floor((sr * dur) / 1000);
  const safeGain = Math.max(0, Math.min(0.25, gain));
  const out = new Int16Array(n);
  let st = (Math.imul(seed, 1_664_525) + 1_013_904_223) >>> 0 || 1;
  let b0 = 0;
  let b1 = 0;
  let hpPrev = 0;

  for (let i = 0; i < n; i++) {
    st = (st ^ (st << 13)) >>> 0;
    st = (st ^ (st >>> 17)) >>> 0;
    st = (st ^ (st << 5)) >>> 0;
    const white = (st / 0xffffffff) * 2 - 1;
    b0 = 0.92 * b0 + 0.08 * white;
    b1 = 0.72 * b1 + 0.28 * b0;
    const shaped = b1 - 0.85 * hpPrev;
    hpPrev = b1;
    const t = i / Math.max(1, n);
    const sinT = Math.sin(Math.PI * t);
    const env = sinT * sinT * (1 - 0.25 * t);
    out[i] = Math.max(-32768, Math.min(32767, Math.round(shaped * env * safeGain * 32767)));
  }
  return out;
}

/** Install the conversational rhythm & speculative VAP tracker on a live call. */
export function installLivingVoiceRhythm(
  input: LiveCallBehaviorsInput,
  env: Env = process.env
): (() => void) | null {
  if (!humanTurnRhythmOn(env)) return null;
  const { sessionId, sessionWithEvents, sessionEventHandlers, cleanupFunctions } = input;
  const state: RhythmState = {
    callerWordsEma: 14,
    agentWordsEma: 0,
    turnCount: 0,
    armed: false,
    armedAtMs: null,
    draftTranscript: '',
    hits: 0,
    cancels: 0,
    lastSavedMs: 0,
  };
  statesBySessionId.set(sessionId, state);
  updateRhythmCue(sessionId, state);

  const onItem = (ev: unknown): void => {
    const item = (ev as { item?: { role?: unknown; textContent?: unknown } } | undefined)?.item;
    if (!item || typeof item.textContent !== 'string') return;
    if (item.role === 'user' || item.role === 'assistant') {
      recordRhythmTurn(sessionId, item.role, item.textContent);
    }
  };
  sessionWithEvents.on?.('conversation_item_added', onItem);
  sessionEventHandlers.push({ event: 'conversation_item_added', handler: onItem });

  const detach = (): void => {
    if (statesBySessionId.get(sessionId) === state) statesBySessionId.delete(sessionId);
    setSessionRhythmCue(sessionId, null);
  };
  cleanupFunctions.push(detach);
  return detach;
}
