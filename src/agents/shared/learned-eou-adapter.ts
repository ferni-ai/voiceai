/**
 * Learned Semantic + Acoustic End-of-Utterance (EOU) Turn-Taking Adapter.
 *
 * Delegates turn-taking decisions to `evaluateAdaptiveEouPolicy` (linguistic +
 * prosodic completeness fusion, per-speaker pause tempo calibration, and
 * dual-threshold Schmitt-trigger barge-in hysteresis) targeting sub-400ms
 * glass-to-glass latency without premature interruption.
 *
 * Gated behind `LEARNED_EOU_TURN_TAKING` (off by default).
 *
 * @module agents/shared/learned-eou-adapter
 */

import { flagOn, type Env } from '../../config/env-flag.js';
import {
  createInitialHysteresis,
  createInitialSpeakerTempo,
  evaluateAdaptiveEouPolicy,
  updateSpeakerTempo,
  type AdaptiveEouDecision,
  type AdaptiveEouInput,
  type AdaptiveEouPolicyConfig,
  type EouHysteresisState,
  type SpeakerTempoState,
} from '../../speech/turn-taking/index.js';

export function learnedEouEnabled(env: Env = process.env): boolean {
  return flagOn('LEARNED_EOU_TURN_TAKING', env);
}

interface EouInputFeatures extends AdaptiveEouInput {
  readonly speakerTempo?: SpeakerTempoState;
  readonly observedPauseMs?: number;
  readonly hysteresis?: EouHysteresisState;
  readonly policyConfig?: AdaptiveEouPolicyConfig;
}

interface EouPrediction {
  readonly probability: number;
  readonly recommendedVADMs: number;
  readonly signals: string[];
  readonly action: AdaptiveEouDecision['action'];
  readonly speakerTempoFactor: number;
  readonly nextHysteresis: EouHysteresisState;
  readonly nextSpeakerTempo: SpeakerTempoState;
}

const DEFAULT_ADAPTER_CONFIG: AdaptiveEouPolicyConfig = {
  minVadMs: 120,
  maxVadMs: 420,
};

/**
 * Predict calibrated end-of-utterance probability, action, and adaptive VAD
 * holdback window in `[120ms, 420ms]`.
 */
export function predictLearnedEou(input: EouInputFeatures): EouPrediction {
  const baseTempo = input.speakerTempo ?? createInitialSpeakerTempo();
  const nextSpeakerTempo =
    typeof input.observedPauseMs === 'number'
      ? updateSpeakerTempo(baseTempo, input.observedPauseMs)
      : baseTempo;
  const hysteresis = input.hysteresis ?? createInitialHysteresis();
  const config: AdaptiveEouPolicyConfig = {
    ...DEFAULT_ADAPTER_CONFIG,
    ...input.policyConfig,
  };

  const decision = evaluateAdaptiveEouPolicy(input, nextSpeakerTempo, hysteresis, config);
  const signals = ['learned_eou', ...decision.signals];
  return {
    probability: decision.probability,
    recommendedVADMs: decision.recommendedVadMs,
    signals,
    action: decision.action,
    speakerTempoFactor: decision.speakerTempoFactor,
    nextHysteresis: decision.nextHysteresis,
    nextSpeakerTempo,
  };
}
