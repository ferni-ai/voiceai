/**
 * Horizon-Zero H5: Dyadic Conversational Physics & Insight-Protecting Silence
 *
 * Computes real-time speaker-listener acoustic entrainment (pitch convergence
 * + speech-rate coupling) and estimates active cognitive-synthesis probability
 * during pauses so Ferni holds bounded warm silence (up to 2400 ms) while a
 * caller forms their own realization, yet responds immediately when asked a
 * direct question or when `safetyHold` is active.
 *
 * Pure L3 domain module: zero Firestore, vendor SDK, or env-flag imports.
 * @module services/horizon-zero/dyadic-silence-engine
 */

export interface DyadicSilenceInput {
  readonly callerPitchSeriesHz: readonly number[];
  readonly companionPitchSeriesHz: readonly number[];
  readonly callerSpeechRateWpm: number;
  readonly companionSpeechRateWpm: number;
  readonly currentSilenceMs: number;
  readonly prePauseSpeechRateDropRatio: number;
  readonly risingThoughtInflection01: number;
  readonly recentSelfCorrectionCount: number;
  readonly callerQuestionAsked: boolean;
  readonly safetyHold?: boolean;
}

type DyadicTurnAction = 'hold_insight_silence' | 'gentle_open_nudge' | 'respond_now';

interface DyadicSilenceReport {
  readonly entrainmentScore01: number;
  readonly insightSynthesisProb01: number;
  readonly recommendedAction: DyadicTurnAction;
  readonly holdSilenceMs: number;
  readonly targetSpeechRateWpm: number;
  readonly safetySuppressed: boolean;
}

const MAX_INSIGHT_SILENCE_MS = 2400;
const clamp = (v: number, lo: number, hi: number): number =>
  Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : lo;
const round3 = (v: number): number => Math.round(v * 1000) / 1000;

function pearson01(xs: readonly number[], ys: readonly number[]): number {
  const n = Math.min(xs.length, ys.length);
  if (n < 3) return 0.5;
  let mx = 0;
  let my = 0;
  for (let i = 0; i < n; i += 1) {
    mx += xs[i] ?? 0;
    my += ys[i] ?? 0;
  }
  mx /= n;
  my /= n;
  let num = 0;
  let dx = 0;
  let dy = 0;
  for (let i = 0; i < n; i += 1) {
    const a = (xs[i] ?? 0) - mx;
    const b = (ys[i] ?? 0) - my;
    num += a * b;
    dx += a * a;
    dy += b * b;
  }
  const denom = Math.sqrt(dx * dy);
  if (denom <= 1e-6) return 0.5;
  return clamp((num / denom + 1) / 2, 0, 1);
}

/**
 * Evaluates dyadic acoustic entrainment and arbitrates insight-protecting silence.
 */
export function evaluateDyadicSilence(input: DyadicSilenceInput): DyadicSilenceReport {
  const callerWpm = clamp(input.callerSpeechRateWpm, 40, 280);
  const compWpm = clamp(input.companionSpeechRateWpm, 40, 280);
  const silenceMs = clamp(input.currentSilenceMs, 0, 15000);

  const pitchSync = pearson01(input.callerPitchSeriesHz, input.companionPitchSeriesHz);
  const rateSync = clamp(1 - Math.abs(callerWpm - compWpm) / 80, 0, 1);
  const entrainmentScore01 = round3(0.55 * pitchSync + 0.45 * rateSync);

  // Move companion pacing gently (35%) toward caller's natural tempo
  const targetSpeechRateWpm = Math.round(compWpm + 0.35 * (callerWpm - compWpm));

  if (input.safetyHold) {
    return {
      entrainmentScore01,
      insightSynthesisProb01: 0,
      recommendedAction: 'respond_now',
      holdSilenceMs: 0,
      targetSpeechRateWpm,
      safetySuppressed: true,
    };
  }

  const slowing = clamp((0.9 - clamp(input.prePauseSpeechRateDropRatio, 0.2, 1.5)) / 0.45, 0, 1);
  const inflection = clamp(input.risingThoughtInflection01, 0, 1);
  const reframing = clamp(input.recentSelfCorrectionCount / 3, 0, 1);
  const logit = -2.1 + 2.4 * slowing + 2.0 * inflection + 1.4 * reframing;
  const insightProb = 1 / (1 + Math.exp(-logit));

  if (input.callerQuestionAsked) {
    return {
      entrainmentScore01,
      insightSynthesisProb01: round3(insightProb),
      recommendedAction: 'respond_now',
      holdSilenceMs: 0,
      targetSpeechRateWpm,
      safetySuppressed: false,
    };
  }

  if (insightProb >= 0.6 && silenceMs < MAX_INSIGHT_SILENCE_MS) {
    const remaining = Math.min(1800, Math.round(MAX_INSIGHT_SILENCE_MS - silenceMs));
    return {
      entrainmentScore01,
      insightSynthesisProb01: round3(insightProb),
      recommendedAction: 'hold_insight_silence',
      holdSilenceMs: remaining,
      targetSpeechRateWpm,
      safetySuppressed: false,
    };
  }

  if (insightProb >= 0.6 && silenceMs >= MAX_INSIGHT_SILENCE_MS) {
    return {
      entrainmentScore01,
      insightSynthesisProb01: round3(insightProb),
      recommendedAction: 'gentle_open_nudge',
      holdSilenceMs: 0,
      targetSpeechRateWpm,
      safetySuppressed: false,
    };
  }

  return {
    entrainmentScore01,
    insightSynthesisProb01: round3(insightProb),
    recommendedAction: 'respond_now',
    holdSilenceMs: 0,
    targetSpeechRateWpm,
    safetySuppressed: false,
  };
}
