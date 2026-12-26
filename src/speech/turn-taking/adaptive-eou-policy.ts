/**
 * Adaptive Semantic + Acoustic End-of-Utterance (EOU) Turn-Taking Policy Engine.
 *
 * Combines linguistic completeness, prosodic cues, per-speaker pause tempo
 * calibration (EMA), and dual-threshold Schmitt-trigger barge-in hysteresis so
 * deliberate speakers are never interrupted mid-thought while snappy exchanges
 * hit sub-200ms VAD release. Pure, deterministic, replay-ready.
 *
 * @module speech/turn-taking/adaptive-eou-policy
 */

type EouPitchTrend = 'rising' | 'falling' | 'flat';
type EouPolicyAction = 'commit' | 'hold' | 'backchannel';

export interface AdaptiveEouInput {
  readonly transcript: string;
  readonly pitchTrend?: EouPitchTrend;
  /** Normalized trailing frame energy [0, 1]. */
  readonly energy?: number;
  /** Observed trailing silence in milliseconds. */
  readonly silenceDurationMs?: number;
  /** Ratio of recent speech rate to caller baseline (< 0.85 indicates phrase-final lengthening). */
  readonly speechRateRatio?: number;
  /** Caller is currently mid-story or emotional vulnerability hold. */
  readonly storyHoldActive?: boolean;
}

export interface SpeakerTempoState {
  readonly avgInterPhrasePauseMs: number;
  readonly observedTurns: number;
}

export interface EouHysteresisState {
  readonly committed: boolean;
  readonly consecutiveCommitFrames: number;
}

export interface AdaptiveEouPolicyConfig {
  readonly minVadMs?: number;
  readonly maxVadMs?: number;
  readonly commitThreshold?: number;
  readonly holdThreshold?: number;
  readonly backchannelSilenceMs?: number;
  readonly requiredStableFrames?: number;
  readonly tempoAlpha?: number;
}

export interface AdaptiveEouDecision {
  readonly action: EouPolicyAction;
  readonly probability: number;
  readonly recommendedVadMs: number;
  readonly speakerTempoFactor: number;
  readonly signals: readonly string[];
  readonly nextHysteresis: EouHysteresisState;
}

const DEFAULT_MIN_VAD_MS = 120;
const DEFAULT_MAX_VAD_MS = 460;
const DEFAULT_COMMIT_THRESHOLD = 0.72;
const DEFAULT_HOLD_THRESHOLD = 0.45;
const DEFAULT_BACKCHANNEL_SILENCE_MS = 550;
const DEFAULT_REQUIRED_STABLE_FRAMES = 2;
const DEFAULT_TEMPO_ALPHA = 0.25;
const BASELINE_PAUSE_MS = 280;

const FINAL_QUESTION = /\?\s*$/;
const FINAL_PUNCT = /[.!]\s*$/;
const DISCOURSE_COMPLETE =
  /\b(?:thanks|thank you|got it|sounds good|yes|yeah|no|nope|okay|ok|sure|please|right)\s*[.!?]?\s*$/i;
const TRAILING_FILLER = /\b(?:um+|uh+|hmm+|erm|like|you know|i mean|well)\s*\.{0,3}\s*$/i;
const TRAILING_CONJUNCTION =
  /\b(?:and|but|or|because|so|if|when|while|that|which|who|to|with|for|about)\s*$/i;
const INCOMPLETE_LEAD_IN =
  /\b(?:first|second|actually|basically|honestly|wait|hold on|let me think)\s*$/i;

function sigmoid(x: number): number {
  return 1 / (1 + Math.exp(-Math.max(-20, Math.min(20, x))));
}

function clamp(v: number, min: number, max: number): number {
  if (!Number.isFinite(v)) return min;
  return Math.max(min, Math.min(max, v));
}

export function createInitialSpeakerTempo(
  avgInterPhrasePauseMs = BASELINE_PAUSE_MS
): SpeakerTempoState {
  return {
    avgInterPhrasePauseMs: clamp(avgInterPhrasePauseMs, 140, 800),
    observedTurns: 0,
  };
}

export function createInitialHysteresis(): EouHysteresisState {
  return { committed: false, consecutiveCommitFrames: 0 };
}

/** Update per-speaker natural pause tempo via bounded exponential moving average. */
export function updateSpeakerTempo(
  state: SpeakerTempoState,
  observedPauseMs: number,
  alpha = DEFAULT_TEMPO_ALPHA
): SpeakerTempoState {
  const boundedPause = clamp(observedPauseMs, 120, 900);
  const boundedAlpha = clamp(alpha, 0.05, 0.6);
  const nextAvg =
    state.observedTurns === 0
      ? boundedPause
      : state.avgInterPhrasePauseMs * (1 - boundedAlpha) + boundedPause * boundedAlpha;
  return {
    avgInterPhrasePauseMs: Math.round(nextAvg),
    observedTurns: state.observedTurns + 1,
  };
}

function scoreLinguisticSignals(text: string, signals: string[]): number {
  let logit = 0;
  if (FINAL_QUESTION.test(text)) {
    logit += 1.65;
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
    logit -= 1.85;
    signals.push('eou:trailing_filler');
  }
  if (TRAILING_CONJUNCTION.test(text)) {
    logit -= 2.1;
    signals.push('eou:trailing_conjunction');
  }
  if (INCOMPLETE_LEAD_IN.test(text)) {
    logit -= 1.3;
    signals.push('eou:incomplete_lead_in');
  }
  return logit;
}

function scoreAcousticSignals(
  input: AdaptiveEouInput,
  tempoFactor: number,
  signals: string[]
): number {
  let logit = 0;
  if (input.pitchTrend === 'falling') {
    logit += 0.85;
    signals.push('eou:falling_pitch');
  } else if (input.pitchTrend === 'rising') {
    logit += FINAL_QUESTION.test(input.transcript) ? 0.55 : -0.7;
    signals.push('eou:rising_pitch');
  }
  if (typeof input.energy === 'number' && input.energy <= 0.15) {
    logit += 0.65;
    signals.push('eou:low_energy');
  }
  if (typeof input.speechRateRatio === 'number' && input.speechRateRatio <= 0.85) {
    logit += 0.45;
    signals.push('eou:phrase_final_lengthening');
  }
  if (typeof input.silenceDurationMs === 'number') {
    const normalizedSilence = input.silenceDurationMs / tempoFactor;
    if (normalizedSilence >= 240) {
      logit += Math.min(1.6, ((normalizedSilence - 240) / 180) * 1.1);
      signals.push('eou:silence_decay');
    }
  }
  if (input.storyHoldActive) {
    logit -= 1.25;
    signals.push('eou:story_hold');
  }
  return logit;
}

interface HysteresisThresholds {
  readonly commitThreshold: number;
  readonly holdThreshold: number;
  readonly backchannelSilenceMs: number;
  readonly requiredStableFrames: number;
}

function resolveHysteresisAction(
  probability: number,
  silenceDurationMs: number,
  hysteresis: EouHysteresisState,
  thresholds: HysteresisThresholds
): { action: EouPolicyAction; nextHysteresis: EouHysteresisState } {
  if (probability >= thresholds.commitThreshold) {
    const frames = hysteresis.consecutiveCommitFrames + 1;
    const shouldCommit = hysteresis.committed || frames >= thresholds.requiredStableFrames;
    return {
      action: shouldCommit ? 'commit' : 'hold',
      nextHysteresis: { committed: shouldCommit, consecutiveCommitFrames: frames },
    };
  }
  if (hysteresis.committed && probability >= thresholds.holdThreshold) {
    return {
      action: 'commit',
      nextHysteresis: {
        committed: true,
        consecutiveCommitFrames: hysteresis.consecutiveCommitFrames,
      },
    };
  }
  const shouldBackchannel =
    silenceDurationMs >= thresholds.backchannelSilenceMs && probability >= thresholds.holdThreshold;
  return {
    action: shouldBackchannel ? 'backchannel' : 'hold',
    nextHysteresis: { committed: false, consecutiveCommitFrames: 0 },
  };
}

/**
 * Evaluate adaptive semantic + acoustic EOU policy with speaker tempo scaling
 * and dual-threshold Schmitt-trigger barge-in hysteresis.
 */
export function evaluateAdaptiveEouPolicy(
  input: AdaptiveEouInput,
  tempo: SpeakerTempoState = createInitialSpeakerTempo(),
  hysteresis: EouHysteresisState = createInitialHysteresis(),
  config: AdaptiveEouPolicyConfig = {}
): AdaptiveEouDecision {
  const minVadMs = config.minVadMs ?? DEFAULT_MIN_VAD_MS;
  const maxVadMs = config.maxVadMs ?? DEFAULT_MAX_VAD_MS;
  const thresholds: HysteresisThresholds = {
    commitThreshold: config.commitThreshold ?? DEFAULT_COMMIT_THRESHOLD,
    holdThreshold: config.holdThreshold ?? DEFAULT_HOLD_THRESHOLD,
    backchannelSilenceMs: config.backchannelSilenceMs ?? DEFAULT_BACKCHANNEL_SILENCE_MS,
    requiredStableFrames: Math.max(
      1,
      config.requiredStableFrames ?? DEFAULT_REQUIRED_STABLE_FRAMES
    ),
  };

  const tempoFactor =
    Math.round(clamp(tempo.avgInterPhrasePauseMs / BASELINE_PAUSE_MS, 0.7, 1.65) * 1000) / 1000;
  const text = input.transcript.trim();
  if (!text) {
    return {
      action: 'hold',
      probability: 0.05,
      recommendedVadMs: maxVadMs,
      speakerTempoFactor: tempoFactor,
      signals: ['adaptive_eou:empty'],
      nextHysteresis: createInitialHysteresis(),
    };
  }

  const signals: string[] = ['adaptive_eou'];
  const logit =
    scoreLinguisticSignals(text, signals) + scoreAcousticSignals(input, tempoFactor, signals);
  const probability = Math.round(sigmoid(logit) * 1000) / 1000;
  const rawVad = minVadMs + (1 - probability) * (maxVadMs - minVadMs);
  const recommendedVadMs = Math.round(clamp(rawVad * tempoFactor, minVadMs, maxVadMs));

  const { action, nextHysteresis } = resolveHysteresisAction(
    probability,
    input.silenceDurationMs ?? 0,
    hysteresis,
    thresholds
  );

  return {
    action,
    probability,
    recommendedVadMs,
    speakerTempoFactor: tempoFactor,
    signals,
    nextHysteresis,
  };
}
