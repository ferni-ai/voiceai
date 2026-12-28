/**
 * Full-Duplex 4-Class Overlap Arbiter (FULL_DUPLEX_OVERLAP_ARBITER, off by default).
 *
 * Classifies concurrent caller audio during agent speech into:
 *   - genuine_interrupt: primary caller taking the floor (yield <150ms)
 *   - backchannel: brief listener acknowledgment ("uh-huh", "mm-hmm", "yeah")
 *   - side_talk: off-axis / secondary-speaker or room-directed aside
 *   - background_noise: non-speech ambient impulse, cough, or speakerphone echo
 *
 * Holds the floor (>= 95% resume) on backchannel, side_talk, and background_noise,
 * and yields immediately (<150ms) on genuine_interrupt.
 *
 * Logs structured counts, ratios, and enums only — never raw transcripts or PII.
 *
 * @module speech/turn-taking/overlap-arbiter
 */

import { flagOn, type Env } from '../../config/env-flag.js';
import { createLogger } from '../../utils/safe-logger.js';

const log = createLogger({ module: 'OverlapArbiter' });

export type OverlapClass = 'genuine_interrupt' | 'backchannel' | 'side_talk' | 'background_noise';

export interface OverlapSignal {
  readonly transcript: string;
  readonly agentSpokenText: string;
  readonly overlapDurationMs: number;
  readonly onsetDurationMs?: number;
  readonly vadSpeechProb?: number;
  readonly snrDb?: number;
  readonly primarySpeakerScore?: number;
  readonly isSecondarySpeaker?: boolean;
  readonly spatialAngleDeg?: number;
  readonly modelInterruptProb?: number;
  readonly elapsedSinceOnsetMs?: number;
  readonly sessionId?: string;
}

export interface OverlapArbiterDecision {
  readonly classification: OverlapClass;
  readonly action: 'yield_floor' | 'hold_floor';
  readonly shouldInterrupt: boolean;
  readonly confidence: number;
  readonly targetYieldMs: number;
  readonly reason: string;
}

const BACKCHANNEL_TOKENS = new Set([
  'mm',
  'mmm',
  'mhm',
  'mmhm',
  'mmhmm',
  'hmm',
  'hm',
  'uh',
  'huh',
  'uhhuh',
  'um',
  'yeah',
  'yep',
  'yup',
  'yes',
  'ya',
  'ok',
  'okay',
  'right',
  'sure',
  'totally',
  'exactly',
  'wow',
  'oh',
  'ah',
  'aha',
  'cool',
  'nice',
  'true',
  'alright',
  'really',
  'ha',
  'haha',
  'gotcha',
  'got',
  'it',
  'i',
  'see',
  'agreed',
]);

const HUMMED_BACKCHANNEL = /^(?:m+h*m*|h+m+|u+h+u*h*)$/;

const INTERRUPT_STARTERS = new Set([
  'wait',
  'stop',
  'hold',
  'hang',
  'actually',
  'sorry',
  'pause',
  'no',
  'nope',
  'nevermind',
  'cancel',
  'switch',
  'skip',
]);

const SIDE_TALK_PATTERNS: readonly RegExp[] = [
  /\b(?:honey|babe|sweetie|sweetheart|kids|guys|buddy|dog|pup)\b/i,
  /\b(?:one sec|be right there|give me a second|not talking to you|on the phone|i'm on a call|im on a call)\b/i,
  /\b(?:can you grab|close the door|turn (?:that|it) down|quiet please|shh|shush)\b/i,
];

const NOISE_MARKER = /^\[(?:noise|cough|sigh|music|inaudible|laughter|static|blank_audio)\]$/i;

const PRIMARY_SPEAKER_MIN = 0.55;
const OFF_AXIS_ANGLE_DEG = 45;
const MIN_SNR_DB = 3;
const MIN_VAD_SPEECH_PROB = 0.6;
const ECHO_OVERLAP_RATIO = 0.75;
const FAST_YIELD_TARGET_MS = 115;
const FAST_ONSET_MIN_MS = 80;
const FAST_ONSET_MODEL_PROB = 0.78;
const FAST_ONSET_VAD_PROB = 0.75;
const FAST_ONSET_MIN_SNR_DB = 8;

const round3 = (n: number): number => Math.round(n * 1000) / 1000;

function normalizeWords(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/-/g, '')
    .split(/[^a-z']+/)
    .map((w) => w.replace(/'/g, ''))
    .filter(Boolean);
}

function isPureBackchannel(tokens: readonly string[]): boolean {
  return (
    tokens.length > 0 &&
    tokens.length <= 4 &&
    tokens.every((t) => BACKCHANNEL_TOKENS.has(t) || HUMMED_BACKCHANNEL.test(t))
  );
}

function computeEchoRatio(tokens: readonly string[], agentSpokenText: string): number {
  if (tokens.length === 0 || !agentSpokenText) return 0;
  const agentSet = new Set(normalizeWords(agentSpokenText));
  if (agentSet.size === 0) return 0;
  let shared = 0;
  for (const token of tokens) {
    if (agentSet.has(token)) shared += 1;
  }
  return shared / tokens.length;
}

function isSideTalkAudio(
  signal: OverlapSignal,
  trimmed: string,
  hasInterruptStarter: boolean
): boolean {
  if (SIDE_TALK_PATTERNS.some((re) => re.test(trimmed))) return true;
  if (
    signal.spatialAngleDeg !== undefined &&
    Math.abs(signal.spatialAngleDeg) > OFF_AXIS_ANGLE_DEG
  ) {
    return true;
  }
  // v51: Never let a transient double-talk speaker-verifier dip override an explicit
  // interrupt starter ("wait", "sorry", "hold") or a strong adaptive interrupt (prob >= 0.80).
  if (hasInterruptStarter || (signal.modelInterruptProb ?? 0) >= 0.8) return false;
  if (signal.isSecondarySpeaker === true) return true;
  return (
    signal.primarySpeakerScore !== undefined && signal.primarySpeakerScore < PRIMARY_SPEAKER_MIN
  );
}

function decide(
  classification: OverlapClass,
  confidence: number,
  reason: string,
  signal: OverlapSignal,
  wordCount: number,
  echoRatio: number
): OverlapArbiterDecision {
  const isInterrupt = classification === 'genuine_interrupt';
  const rawElapsed = signal.elapsedSinceOnsetMs ?? signal.onsetDurationMs ?? 80;
  const elapsedForYield = Number.isFinite(rawElapsed) ? rawElapsed : 80;
  const decision: OverlapArbiterDecision = {
    classification,
    action: isInterrupt ? 'yield_floor' : 'hold_floor',
    shouldInterrupt: isInterrupt,
    confidence: round3(Math.min(1, Math.max(0, confidence))),
    targetYieldMs: isInterrupt
      ? Math.min(FAST_YIELD_TARGET_MS, Math.max(0, Math.round(elapsedForYield)))
      : 0,
    reason,
  };
  log.info(
    {
      sessionId: signal.sessionId,
      classification: decision.classification,
      action: decision.action,
      confidence: decision.confidence,
      targetYieldMs: decision.targetYieldMs,
      overlapDurationMs: signal.overlapDurationMs,
      ...(signal.onsetDurationMs !== undefined && { onsetDurationMs: signal.onsetDurationMs }),
      ...(signal.vadSpeechProb !== undefined && { vadSpeechProb: round3(signal.vadSpeechProb) }),
      ...(signal.snrDb !== undefined && { snrDb: round3(signal.snrDb) }),
      ...(signal.modelInterruptProb !== undefined && {
        modelInterruptProb: round3(signal.modelInterruptProb),
      }),
      wordCount,
      echoRatio: round3(echoRatio),
      reason: decision.reason,
    },
    'OVERLAP_ARBITER_DECISION'
  );
  return decision;
}

/** Whether FULL_DUPLEX_OVERLAP_ARBITER is active (off by default). */
export function fullDuplexOverlapArbiterOn(env: Env = process.env): boolean {
  return flagOn('FULL_DUPLEX_OVERLAP_ARBITER', env);
}

/**
 * Classify concurrent caller audio into one of 4 overlap classes.
 * Holds the floor for backchannels, side-talk, and background noise; yields <120ms
 * on genuine primary-caller barge-in.
 */
export function classifyOverlap(signal: OverlapSignal): OverlapArbiterDecision {
  const trimmed = signal.transcript.trim();
  const tokens = normalizeWords(trimmed);
  const echoRatio = computeEchoRatio(tokens, signal.agentSpokenText);
  const rawOnset = signal.onsetDurationMs ?? signal.overlapDurationMs;
  const effectiveOnsetMs = Number.isFinite(rawOnset) ? Math.max(0, rawOnset) : 0;

  if (NOISE_MARKER.test(trimmed)) {
    return decide('background_noise', 0.96, 'noise_marker', signal, 0, echoRatio);
  }
  if (
    (signal.vadSpeechProb !== undefined && signal.vadSpeechProb < MIN_VAD_SPEECH_PROB) ||
    (signal.snrDb !== undefined && signal.snrDb < MIN_SNR_DB && tokens.length <= 1)
  ) {
    return decide('background_noise', 0.92, 'low_vad_or_snr', signal, tokens.length, echoRatio);
  }
  const hasInterruptStarter = tokens.length > 0 && INTERRUPT_STARTERS.has(tokens[0] ?? '');
  if (isSideTalkAudio(signal, trimmed, hasInterruptStarter)) {
    return decide('side_talk', 0.91, 'off_axis_or_room_aside', signal, tokens.length, echoRatio);
  }
  if (isPureBackchannel(tokens)) {
    return decide('backchannel', 0.95, 'lexical_backchannel', signal, tokens.length, echoRatio);
  }
  if (echoRatio >= ECHO_OVERLAP_RATIO) {
    return decide('background_noise', 0.9, 'speakerphone_echo', signal, tokens.length, echoRatio);
  }
  if (hasInterruptStarter) {
    return decide(
      'genuine_interrupt',
      0.94,
      'explicit_interrupt_cue',
      signal,
      tokens.length,
      echoRatio
    );
  }
  if (tokens.length >= 2) {
    return decide(
      'genuine_interrupt',
      0.9,
      'substantive_caller_words',
      signal,
      tokens.length,
      echoRatio
    );
  }
  if (
    tokens.length === 1 &&
    (effectiveOnsetMs >= 450 ||
      (signal.modelInterruptProb ?? 0) >= 0.72 ||
      ((signal.vadSpeechProb ?? 0) >= 0.85 && (signal.snrDb ?? 0) >= 12 && effectiveOnsetMs >= 100))
  ) {
    return decide(
      'genuine_interrupt',
      0.84,
      'single_word_sustained_interrupt',
      signal,
      tokens.length,
      echoRatio
    );
  }
  if (
    tokens.length === 0 &&
    signal.modelInterruptProb !== undefined &&
    signal.modelInterruptProb >= FAST_ONSET_MODEL_PROB &&
    (signal.vadSpeechProb ?? 0.85) >= FAST_ONSET_VAD_PROB &&
    (signal.snrDb ?? 12) >= FAST_ONSET_MIN_SNR_DB &&
    effectiveOnsetMs >= FAST_ONSET_MIN_MS
  ) {
    const conf = Math.min(0.95, 0.8 + (signal.modelInterruptProb - FAST_ONSET_MODEL_PROB) * 0.6);
    return decide('genuine_interrupt', conf, 'high_confidence_acoustic_onset', signal, 0, echoRatio); // prettier-ignore
  }
  if (
    tokens.length === 0 &&
    effectiveOnsetMs >= 950 &&
    (signal.vadSpeechProb ?? 0.8) >= 0.7 &&
    (signal.modelInterruptProb ?? 0.75) >= 0.65 &&
    (signal.snrDb ?? 10) >= 6
  ) {
    return decide('genuine_interrupt', 0.82, 'sustained_primary_vad', signal, 0, echoRatio);
  }
  if (
    tokens.length === 0 &&
    signal.modelInterruptProb !== undefined &&
    signal.modelInterruptProb < 0.5
  ) {
    // prettier-ignore
    return decide('backchannel', 0.86, 'low_model_interrupt_prob', signal, 0, echoRatio);
  }
  if (tokens.length === 0 && effectiveOnsetMs < 260) {
    return decide('background_noise', 0.88, 'short_unvoiced_impulse', signal, 0, echoRatio);
  }
  return decide('backchannel', 0.78, 'unconfirmed_brief_overlap', signal, tokens.length, echoRatio);
}
