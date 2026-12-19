/**
 * Learned Semantic + Acoustic Full-Duplex Turn-Taking / End-of-Utterance (EOU) Arbiter.
 *
 * Replaces static heuristic silence windows with a fused turn-taking probability
 * model combining semantic completeness, prosodic falling pitch / energy decay,
 * silence duration, and backchannel detection to hit sub-400ms glass-to-glass
 * handoffs without cutting off mid-thought speakers.
 *
 * @module services/platform/semantic-eou-arbiter
 */

export interface EouTurnSignal {
  readonly partialTranscript: string;
  readonly silenceDurationMs: number;
  readonly semanticCompletenessProb: number; // 0..1 from EOU head / LM scorer
  readonly pitchSlopeHzPerSec: number; // negative = falling terminal contour
  readonly trailingEnergyDb: number; // e.g. -55 dB silence vs -18 dB active speech
  readonly vadSpeechProb: number; // 0..1 current frame speech probability
  readonly agentCurrentlySpeaking: boolean;
  readonly targetLatencyBudgetMs?: number;
}

type EouAction =
  | 'commit_turn_now'
  | 'speculative_prefill'
  | 'hold_floor_listening'
  | 'treat_as_backchannel'
  | 'barge_in_yield_floor';

interface EouDecision {
  readonly action: EouAction;
  readonly eouConfidence: number; // 0..1 fused posterior
  readonly recommendedWaitMs: number;
  readonly projectedGlassToGlassMs: number;
  readonly meetsSub400MsTarget: boolean;
  readonly rationale: readonly string[];
}

const BACKCHANNEL_TOKENS = new Set([
  'uh-huh',
  'uh huh',
  'mm-hmm',
  'mmhmm',
  'mhm',
  'yeah',
  'yep',
  'right',
  'okay',
  'ok',
  'sure',
  'gotcha',
]);

const CONTINUATION_ENDINGS = /\b(and|but|so|because|or|if|when|that|which|um|uh|like)\s*$/i;
const DEFAULT_TARGET_LATENCY_MS = 380;
const BASE_PIPELINE_OVERHEAD_MS = 185;

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function round3(v: number): number {
  return Math.round(v * 1000) / 1000;
}

function isBackchannelPhrase(transcript: string): boolean {
  const cleaned = transcript
    .trim()
    .toLowerCase()
    .replace(/[.!?,]+$/g, '');
  return cleaned !== '' && BACKCHANNEL_TOKENS.has(cleaned);
}

function computeFusedEouConfidence(signal: EouTurnSignal, rationale: string[]): number {
  const semantic = clamp(signal.semanticCompletenessProb, 0, 1);
  const prosodicFall = clamp((-signal.pitchSlopeHzPerSec + 10) / 60, 0, 1);
  const energyDecay = clamp((-signal.trailingEnergyDb - 25) / 30, 0, 1);
  const silenceFactor = clamp(signal.silenceDurationMs / 320, 0, 1);
  const quietNow = 1 - clamp(signal.vadSpeechProb, 0, 1);

  let fused =
    0.42 * semantic +
    0.2 * prosodicFall +
    0.15 * energyDecay +
    0.15 * silenceFactor +
    0.08 * quietNow;

  if (CONTINUATION_ENDINGS.test(signal.partialTranscript.trim())) {
    fused *= 0.65;
    rationale.push('trailing_conjunction_or_filler_hold');
  }
  if (signal.pitchSlopeHzPerSec < -15) {
    rationale.push('falling_terminal_prosody');
  }
  if (semantic >= 0.8) {
    rationale.push('high_semantic_completeness');
  }

  return round3(clamp(fused, 0, 1));
}

export function arbitrateSemanticEou(signal: EouTurnSignal): EouDecision {
  const rationale: string[] = [];
  const budgetMs = Math.max(250, signal.targetLatencyBudgetMs ?? DEFAULT_TARGET_LATENCY_MS);
  const trimmed = signal.partialTranscript.trim();

  if (signal.agentCurrentlySpeaking) {
    if (isBackchannelPhrase(trimmed)) {
      rationale.push('short_backchannel_during_agent_turn');
      return {
        action: 'treat_as_backchannel',
        eouConfidence: 0.15,
        recommendedWaitMs: 0,
        projectedGlassToGlassMs: 0,
        meetsSub400MsTarget: true,
        rationale,
      };
    }
    const wordCount = trimmed === '' ? 0 : trimmed.split(/\s+/).length;
    if (wordCount >= 2 || signal.vadSpeechProb >= 0.75) {
      rationale.push('sustained_user_barge_in');
      return {
        action: 'barge_in_yield_floor',
        eouConfidence: 0.9,
        recommendedWaitMs: 0,
        projectedGlassToGlassMs: BASE_PIPELINE_OVERHEAD_MS,
        meetsSub400MsTarget: true,
        rationale,
      };
    }
  }

  const eouConfidence = computeFusedEouConfidence(signal, rationale);
  const commitThreshold = 0.76;
  const prefillThreshold = 0.56;

  let action: EouAction = 'hold_floor_listening';
  let recommendedWaitMs = 280;

  if (eouConfidence >= commitThreshold && signal.vadSpeechProb < 0.35) {
    action = 'commit_turn_now';
    recommendedWaitMs = 0;
  } else if (eouConfidence >= prefillThreshold && signal.vadSpeechProb < 0.5) {
    action = 'speculative_prefill';
    recommendedWaitMs = Math.max(40, Math.round((commitThreshold - eouConfidence) * 450));
  } else {
    rationale.push('speaker_still_holding_floor');
  }

  const projectedGlassToGlassMs = Math.round(
    BASE_PIPELINE_OVERHEAD_MS + signal.silenceDurationMs * 0.35 + recommendedWaitMs
  );

  return {
    action,
    eouConfidence,
    recommendedWaitMs,
    projectedGlassToGlassMs,
    meetsSub400MsTarget: projectedGlassToGlassMs <= Math.min(400, budgetMs + 20),
    rationale,
  };
}
