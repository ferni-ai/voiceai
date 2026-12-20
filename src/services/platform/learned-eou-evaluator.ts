/**
 * Semantic + Acoustic End-of-Utterance (EOU) Turn Evaluator
 *
 * Pure deterministic full-duplex turn-taking classifier fusing:
 * - Acoustic cues (pause duration, pitch finality slope, trailing energy drop)
 * - Semantic/syntactic completion cues (trailing conjunctions/hesitations vs terminal clauses)
 * - Backchannel & overlap detection during agent speech (suppressing false barge-in)
 * - Target <400ms glass-to-glass latency decisioning (commit | hold | suppress_backchannel | barge_in)
 *
 * @module services/platform/learned-eou-evaluator
 */

export interface EouFrameInput {
  frameId: string;
  transcriptSoFar: string;
  silenceMs: number;
  pitchSlopeHzPerSec: number;
  trailingEnergyDb: number;
  agentSpeaking: boolean;
  echoConfidence?: number;
}

export interface LearnedEouInput {
  sessionId: string;
  frames: EouFrameInput[];
  commitThreshold?: number;
  targetResponseBudgetMs?: number;
}

type EouDecision = 'commit_turn' | 'hold_floor' | 'suppress_backchannel' | 'barge_in';

interface FrameEouAssessment {
  frameId: string;
  acousticScore: number;
  semanticScore: number;
  fusedEouProbability: number;
  recommendedWaitMs: number;
  decision: EouDecision;
  reasons: string[];
}

interface LearnedEouReport {
  sessionId: string;
  status: 'responsive' | 'over_holding' | 'barge_in_noisy' | 'empty';
  frameCount: number;
  commitCount: number;
  holdCount: number;
  bargeInCount: number;
  suppressedBackchannelCount: number;
  meanFusedProbability: number;
  estimatedAvgWaitMs: number;
  sub400msEligibleRate: number;
  frames: FrameEouAssessment[];
}

const BACKCHANNEL_REGEX = /^(uh-?huh|mm-?hmm|mhm|yeah|yep|right|okay|ok|sure|got it|nice|wow)\.?$/i;
const TRAILING_CONTINUATION_REGEX =
  /\b(and|but|or|so|because|if|that|which|when|while|um|uh|like|well|actually)\s*$/i;
const TERMINAL_PUNCT_REGEX = /[.?!]\s*$/;
const QUESTION_LEAD_REGEX = /^(what|when|where|who|why|how|can|could|would|do|did|is|are|will)\b/i;

const clamp01 = (v: number): number => (Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0);
const round4 = (v: number): number => Math.round(v * 10000) / 10000;

function computeAcousticScore(frame: EouFrameInput, reasons: string[]): number {
  const silenceNorm = clamp01(frame.silenceMs / 550);
  // Falling pitch (negative slope) or crisp rising question pitch indicates prosodic finality
  const pitchFinality =
    frame.pitchSlopeHzPerSec <= -25 ? 0.9 : frame.pitchSlopeHzPerSec >= 35 ? 0.82 : 0.45;
  const energyQuiet =
    frame.trailingEnergyDb <= -38 ? 0.9 : frame.trailingEnergyDb <= -28 ? 0.6 : 0.25;

  if (frame.silenceMs >= 320) reasons.push('sufficient_pause');
  if (frame.pitchSlopeHzPerSec <= -25) reasons.push('falling_terminal_prosody');
  if (frame.trailingEnergyDb <= -38) reasons.push('trailing_energy_drop');

  return round4(clamp01(0.5 * silenceNorm + 0.3 * pitchFinality + 0.2 * energyQuiet));
}

function computeSemanticScore(transcript: string, reasons: string[]): number {
  const trimmed = transcript.trim();
  if (trimmed.length === 0) return 0;

  let score = 0.55;
  const words = trimmed.split(/\s+/).filter((w) => w.length > 0);
  if (TERMINAL_PUNCT_REGEX.test(trimmed)) {
    score += 0.28;
    reasons.push('terminal_punctuation');
  }
  if (QUESTION_LEAD_REGEX.test(trimmed) && words.length >= 3) {
    score += 0.14;
    reasons.push('complete_question_structure');
  }
  if (TRAILING_CONTINUATION_REGEX.test(trimmed)) {
    score -= 0.42;
    reasons.push('trailing_continuation_token');
  }
  if (words.length <= 2 && !TERMINAL_PUNCT_REGEX.test(trimmed)) {
    score -= 0.15;
    reasons.push('fragment_length');
  }
  return round4(clamp01(score));
}

function decideFrame(
  frame: EouFrameInput,
  threshold: number,
  budgetMs: number
): FrameEouAssessment {
  const reasons: string[] = [];
  const trimmed = frame.transcriptSoFar.trim();
  const acousticScore = computeAcousticScore(frame, reasons);
  const semanticScore = computeSemanticScore(trimmed, reasons);
  const fusedEouProbability = round4(clamp01(0.52 * semanticScore + 0.48 * acousticScore));

  if (frame.agentSpeaking) {
    const echoConf = frame.echoConfidence ?? 0;
    if (echoConf >= 0.75 || BACKCHANNEL_REGEX.test(trimmed)) {
      reasons.push(echoConf >= 0.75 ? 'echo_suppressed' : 'backchannel_during_tts');
      return {
        frameId: frame.frameId,
        acousticScore,
        semanticScore,
        fusedEouProbability,
        recommendedWaitMs: 0,
        decision: 'suppress_backchannel',
        reasons,
      };
    }

    const words = trimmed.split(/\s+/).filter((w) => w.length > 0);
    if (words.length >= 2 && frame.trailingEnergyDb > -30) {
      reasons.push('sustained_user_barge_in');
      return {
        frameId: frame.frameId,
        acousticScore,
        semanticScore,
        fusedEouProbability,
        recommendedWaitMs: 0,
        decision: 'barge_in',
        reasons,
      };
    }
  }

  const commit = fusedEouProbability >= threshold;
  const recommendedWaitMs = commit
    ? Math.min(budgetMs, Math.max(80, Math.round(frame.silenceMs + 120)))
    : Math.max(250, Math.round((1 - fusedEouProbability) * 700));

  return {
    frameId: frame.frameId,
    acousticScore,
    semanticScore,
    fusedEouProbability,
    recommendedWaitMs,
    decision: commit ? 'commit_turn' : 'hold_floor',
    reasons,
  };
}

export function evaluateLearnedEouTurns(input: LearnedEouInput): LearnedEouReport {
  const commitThreshold = input.commitThreshold ?? 0.68;
  const targetBudgetMs = input.targetResponseBudgetMs ?? 380;

  if (input.frames.length === 0) {
    return {
      sessionId: input.sessionId,
      status: 'empty',
      frameCount: 0,
      commitCount: 0,
      holdCount: 0,
      bargeInCount: 0,
      suppressedBackchannelCount: 0,
      meanFusedProbability: 0,
      estimatedAvgWaitMs: 0,
      sub400msEligibleRate: 0,
      frames: [],
    };
  }

  const frames = input.frames.map((frame) => decideFrame(frame, commitThreshold, targetBudgetMs));
  const commitCount = frames.filter((f) => f.decision === 'commit_turn').length;
  const holdCount = frames.filter((f) => f.decision === 'hold_floor').length;
  const bargeInCount = frames.filter((f) => f.decision === 'barge_in').length;
  const suppressedBackchannelCount = frames.filter(
    (f) => f.decision === 'suppress_backchannel'
  ).length;

  const meanFusedProbability = round4(
    frames.reduce((s, f) => s + f.fusedEouProbability, 0) / frames.length
  );
  const committedFrames = frames.filter((f) => f.decision === 'commit_turn');
  const estimatedAvgWaitMs =
    committedFrames.length > 0
      ? Math.round(
          committedFrames.reduce((s, f) => s + f.recommendedWaitMs, 0) / committedFrames.length
        )
      : Math.round(frames.reduce((s, f) => s + f.recommendedWaitMs, 0) / frames.length);
  const sub400msEligibleRate =
    committedFrames.length > 0
      ? round4(
          committedFrames.filter((f) => f.recommendedWaitMs <= 400).length / committedFrames.length
        )
      : 0;

  const bargeInRate = bargeInCount / frames.length;
  const status =
    bargeInRate > 0.4
      ? 'barge_in_noisy'
      : estimatedAvgWaitMs > 450 && commitCount === 0
        ? 'over_holding'
        : 'responsive';

  return {
    sessionId: input.sessionId,
    status,
    frameCount: frames.length,
    commitCount,
    holdCount,
    bargeInCount,
    suppressedBackchannelCount,
    meanFusedProbability,
    estimatedAvgWaitMs,
    sub400msEligibleRate,
    frames,
  };
}
