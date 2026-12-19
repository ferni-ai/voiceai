/**
 * Learned Semantic + Acoustic Full-Duplex Turn-Taking & EOU Scorer
 *
 * Joint acoustic + prosodic + semantic end-of-utterance probability scorer that
 * replaces static silence timers with cadence-adaptive turn-taking decisions:
 * - Calibrated logistic EOU probability over silence, pitch contour, energy decay,
 *   semantic completeness, and filler markers
 * - Speaker-cadence adaptive pause tolerance
 * - Full-duplex barge-in vs. cooperative backchannel discrimination
 * - Speculative LLM prefill triggering & sub-400ms glass-to-glass budget allocation
 */

export interface EouTurnSignals {
  readonly silenceMs: number;
  readonly pitchSlopeSemitonesPerSec: number;
  readonly energyDropDb: number;
  readonly semanticCompleteness: number;
  readonly endsWithFiller: boolean;
  readonly userSpeakingRateWpm?: number;
  readonly agentCurrentlySpeaking?: boolean;
  readonly overlapMs?: number;
  readonly targetGlassToGlassMs?: number;
}

type TurnTakingAction = 'hold_floor' | 'emit_backchannel' | 'yield_and_respond' | 'barge_in_yield';

interface StageLatencyBudget {
  readonly sttMs: number;
  readonly llmTtftMs: number;
  readonly ttsTtfbMs: number;
  readonly networkMarginMs: number;
}

export interface EouTurnDecision {
  readonly action: TurnTakingAction;
  readonly eouProbability: number;
  readonly recommendedWaitMs: number;
  readonly speculativePrefill: boolean;
  readonly stageBudgetMs: StageLatencyBudget;
  readonly dominantSignals: readonly string[];
}

const DEFAULT_WPM = 145;
const DEFAULT_TARGET_G2G_MS = 380;
const BARGE_IN_OVERLAP_MS = 220;
const SPECULATIVE_PREFILL_THRESHOLD = 0.55;
const COMMIT_EOU_THRESHOLD = 0.72;

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function round(value: number, decimals = 4): number {
  const factor = Math.pow(10, decimals);
  return Math.round(value * factor) / factor;
}

function sigmoid(x: number): number {
  return 1 / (1 + Math.exp(-x));
}

function allocateStageBudget(targetMs: number): StageLatencyBudget {
  const clamped = clamp(Math.round(targetMs), 200, 1200);
  const sttMs = Math.round(clamped * 0.22);
  const llmTtftMs = Math.round(clamped * 0.42);
  const ttsTtfbMs = Math.round(clamped * 0.24);
  const networkMarginMs = Math.max(0, clamped - sttMs - llmTtftMs - ttsTtfbMs);
  return { sttMs, llmTtftMs, ttsTtfbMs, networkMarginMs };
}

function computeProsodicLogit(signals: EouTurnSignals): { logit: number; tags: string[] } {
  const tags: string[] = [];
  let logit = 0;

  if (signals.pitchSlopeSemitonesPerSec <= -3.0) {
    logit += 0.95;
    tags.push('falling_terminal_pitch');
  } else if (signals.pitchSlopeSemitonesPerSec >= 4.0) {
    logit += 0.75;
    tags.push('rising_question_pitch');
  } else if (Math.abs(signals.pitchSlopeSemitonesPerSec) <= 1.2) {
    logit -= 0.45;
    tags.push('flat_continuation_pitch');
  }

  if (signals.energyDropDb >= 8) {
    logit += 0.7;
    tags.push('terminal_energy_decay');
  } else if (signals.energyDropDb <= 2) {
    logit -= 0.35;
  }

  return { logit, tags };
}

function computeSilenceFactor(silenceMs: number, speakingRateWpm: number): number {
  const safeRate = clamp(speakingRateWpm, 70, 240);
  const cadenceScale = DEFAULT_WPM / safeRate;
  const effectiveThresholdMs = 420 * cadenceScale;
  return clamp((silenceMs - effectiveThresholdMs) / 260, -2.5, 3.0);
}

function decideDuplexOverlap(
  signals: EouTurnSignals,
  stageBudgetMs: StageLatencyBudget
): EouTurnDecision {
  const overlapMs = Math.max(0, signals.overlapMs ?? 0);
  if (overlapMs >= BARGE_IN_OVERLAP_MS) {
    return {
      action: 'barge_in_yield',
      eouProbability: 0,
      recommendedWaitMs: 0,
      speculativePrefill: false,
      stageBudgetMs,
      dominantSignals: ['sustained_user_barge_in'],
    };
  }
  return {
    action: 'hold_floor',
    eouProbability: 0,
    recommendedWaitMs: Math.max(0, BARGE_IN_OVERLAP_MS - overlapMs),
    speculativePrefill: false,
    stageBudgetMs,
    dominantSignals: ['brief_cooperative_overlap'],
  };
}

export function scoreLearnedEouTurn(signals: EouTurnSignals): EouTurnDecision {
  const stageBudgetMs = allocateStageBudget(signals.targetGlassToGlassMs ?? DEFAULT_TARGET_G2G_MS);

  if (signals.agentCurrentlySpeaking === true && (signals.overlapMs ?? 0) > 0) {
    return decideDuplexOverlap(signals, stageBudgetMs);
  }

  const semantic = clamp(signals.semanticCompleteness, 0, 1);
  const silenceTerm = computeSilenceFactor(
    Math.max(0, signals.silenceMs),
    signals.userSpeakingRateWpm ?? DEFAULT_WPM
  );
  const prosody = computeProsodicLogit(signals);
  const tags = [...prosody.tags];

  let logit = -0.55 + silenceTerm * 1.15 + (semantic - 0.5) * 3.2 + prosody.logit;
  if (semantic >= 0.8) tags.push('semantic_clause_complete');
  if (semantic <= 0.35) tags.push('semantic_clause_incomplete');

  if (signals.endsWithFiller) {
    logit -= 1.4;
    tags.push('trailing_hesitation_filler');
  }
  if (signals.silenceMs >= 700) tags.push('extended_pause');

  const eouProbability = round(sigmoid(logit), 4);
  const speculativePrefill = eouProbability >= SPECULATIVE_PREFILL_THRESHOLD;

  if (eouProbability >= COMMIT_EOU_THRESHOLD) {
    return {
      action: 'yield_and_respond',
      eouProbability,
      recommendedWaitMs: 0,
      speculativePrefill: true,
      stageBudgetMs,
      dominantSignals: tags.slice(0, 4),
    };
  }

  if (signals.silenceMs >= 450 && semantic < 0.5 && !signals.endsWithFiller) {
    return {
      action: 'emit_backchannel',
      eouProbability,
      recommendedWaitMs: 320,
      speculativePrefill,
      stageBudgetMs,
      dominantSignals: tags.slice(0, 4),
    };
  }

  const remainingWait = Math.round(clamp((COMMIT_EOU_THRESHOLD - eouProbability) * 750, 80, 650));
  return {
    action: 'hold_floor',
    eouProbability,
    recommendedWaitMs: remainingWait,
    speculativePrefill,
    stageBudgetMs,
    dominantSignals: tags.slice(0, 4),
  };
}
