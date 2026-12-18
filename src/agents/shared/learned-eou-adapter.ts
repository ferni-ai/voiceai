/**
 * Learned Semantic + Acoustic End-of-Utterance (EOU) Turn-Taking Adapter.
 *
 * Replaces static silence thresholds with a calibrated logistic fusion over
 * acoustic prosody features (silence duration, terminal pitch slope, energy
 * decay) and linguistic completeness features (sentence-final punctuation,
 * question/command cues, conjunction/filler holdbacks) targeting sub-400ms
 * glass-to-glass response latency without premature barge-in.
 *
 * Gated behind `LEARNED_EOU_TURN_TAKING` (off by default).
 *
 * @module agents/shared/learned-eou-adapter
 */

import { flagOn, type Env } from '../../config/env-flag.js';

export function learnedEouEnabled(env: Env = process.env): boolean {
  return flagOn('LEARNED_EOU_TURN_TAKING', env);
}

interface EouInputFeatures {
  readonly transcript: string;
  readonly pitchTrend?: 'rising' | 'falling' | 'flat';
  /** Normalized trailing frame energy [0, 1] */
  readonly energy?: number;
  /** Observed trailing silence in milliseconds */
  readonly silenceDurationMs?: number;
}

interface EouPrediction {
  readonly probability: number;
  readonly recommendedVADMs: number;
  readonly signals: string[];
}

const MIN_EOU_VAD_MS = 120;
const MAX_EOU_VAD_MS = 420;

const FINAL_QUESTION = /\?\s*$/;
const FINAL_PUNCT = /[.!]\s*$/;
const DISCOURSE_COMPLETE =
  /\b(?:thanks|thank you|got it|sounds good|yes|yeah|no|nope|okay|ok|sure|please|right)\s*[.!?]?\s*$/i;
const TRAILING_FILLER = /\b(?:um+|uh+|hmm+|erm|like|you know|i mean|well)\s*\.{0,3}\s*$/i;
const TRAILING_CONJUNCTION =
  /\b(?:and|but|or|because|so|if|when|while|that|which|who|to|with|for|about)\s*$/i;

function sigmoid(x: number): number {
  return 1 / (1 + Math.exp(-Math.max(-20, Math.min(20, x))));
}

/**
 * Predict calibrated end-of-utterance probability and adaptive VAD holdback
 * window in `[120ms, 420ms]`.
 */
export function predictLearnedEou(input: EouInputFeatures): EouPrediction {
  const text = input.transcript.trim();
  if (!text) {
    return { probability: 0.05, recommendedVADMs: MAX_EOU_VAD_MS, signals: ['learned_eou:empty'] };
  }

  let logit = 0.0;
  const signals: string[] = ['learned_eou'];

  if (FINAL_QUESTION.test(text)) {
    logit += 1.6;
    signals.push('eou:question');
  } else if (FINAL_PUNCT.test(text)) {
    logit += 1.1;
    signals.push('eou:sentence_final');
  }

  if (DISCOURSE_COMPLETE.test(text)) {
    logit += 0.9;
    signals.push('eou:discourse_complete');
  }

  if (TRAILING_FILLER.test(text)) {
    logit -= 1.8;
    signals.push('eou:trailing_filler');
  }

  if (TRAILING_CONJUNCTION.test(text)) {
    logit -= 2.1;
    signals.push('eou:trailing_conjunction');
  }

  if (input.pitchTrend === 'falling') {
    logit += 0.85;
    signals.push('eou:falling_pitch');
  } else if (input.pitchTrend === 'rising') {
    logit += 0.45;
    signals.push('eou:rising_pitch');
  }

  if (input.energy !== undefined && input.energy < 0.2) {
    logit += 0.55;
    signals.push('eou:low_energy');
  }

  if (input.silenceDurationMs !== undefined) {
    // Each 100ms past 150ms shifts log-odds toward turn completion
    const silenceBoost = Math.max(-0.5, Math.min(1.5, (input.silenceDurationMs - 150) / 150));
    logit += silenceBoost;
    if (input.silenceDurationMs >= 250) signals.push('eou:sustained_silence');
  }

  const probability = Math.round(sigmoid(logit) * 10_000) / 10_000;
  const recommendedVADMs = Math.round(
    MAX_EOU_VAD_MS - probability * (MAX_EOU_VAD_MS - MIN_EOU_VAD_MS)
  );

  return { probability, recommendedVADMs, signals };
}
