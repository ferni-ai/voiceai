/**
 * Semantic Turn-Taking & Interruption Recovery Arbiter.
 *
 * Pure L2/L3 full-duplex floor-control engine fusing acoustic barge-in duration,
 * semantic end-of-utterance (EOU) completion probability, backchannel likelihood,
 * echo suppression, and active TTS clause progress into deterministic directives.
 *
 * Zero vendor SDKs, zero network I/O, zero PII logging.
 *
 * @module services/platform/turn-taking-arbiter
 */

type TurnTakingAction =
  | 'yield_immediately'
  | 'absorb_backchannel'
  | 'finish_current_clause'
  | 'hold_floor_and_listen'
  | 'take_turn';

export interface TurnTakingSignalSnapshot {
  readonly callId: string;
  /** Overlapping caller speech duration in milliseconds (0 when no barge-in). */
  readonly bargeInDurationMs: number;
  /** Learned semantic end-of-utterance completion probability in [0, 1]. */
  readonly semanticCompletionConfidence: number;
  /** Probability that overlapping speech is a non-interrupting backchannel in [0, 1]. */
  readonly backchannelProbability: number;
  /** Fraction of current assistant utterance already spoken in [0, 1]. */
  readonly assistantTtsProgressRatio: number;
  /** Remaining words in the assistant's active sentence clause. */
  readonly assistantWordsRemainingInClause: number;
  /** Caller correction or emotional urgency score in [0, 1]. */
  readonly callerUrgencyScore: number;
  /** True when the acoustic echo window flags self-echo. */
  readonly isEchoSuspected: boolean;
  /** Recent false interrupts in this call, used to dampen over-triggering. */
  readonly consecutiveFalseInterrupts: number;
}

export interface TurnTakingPolicy {
  readonly urgentOverrideScore: number;
  readonly backchannelConfidenceThreshold: number;
  readonly maxBackchannelDurationMs: number;
  readonly softInterruptDurationMs: number;
  readonly hardYieldDurationMs: number;
  readonly maxFinishClauseWords: number;
  readonly finishClauseMinProgress: number;
  readonly semanticCompleteThreshold: number;
  readonly resumeBookmarkMaxProgress: number;
}

export interface TurnTakingDirective {
  readonly callId: string;
  readonly action: TurnTakingAction;
  readonly shouldCancelTts: boolean;
  readonly shouldCaptureResumeBookmark: boolean;
  readonly resumeGraceWindowMs: number;
  readonly updatedVadSilenceTimeoutMs: number;
  readonly confidence: number;
  readonly reasonCodes: readonly string[];
}

export const DEFAULT_TURN_TAKING_POLICY: TurnTakingPolicy = {
  urgentOverrideScore: 0.78,
  backchannelConfidenceThreshold: 0.72,
  maxBackchannelDurationMs: 650,
  softInterruptDurationMs: 240,
  hardYieldDurationMs: 700,
  maxFinishClauseWords: 5,
  finishClauseMinProgress: 0.65,
  semanticCompleteThreshold: 0.75,
  resumeBookmarkMaxProgress: 0.85,
};

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function makeDirective(
  callId: string,
  action: TurnTakingAction,
  options: {
    shouldCancelTts: boolean;
    shouldCaptureResumeBookmark: boolean;
    resumeGraceWindowMs: number;
    updatedVadSilenceTimeoutMs: number;
    confidence: number;
    reasonCodes: string[];
  }
): TurnTakingDirective {
  return {
    callId,
    action,
    shouldCancelTts: options.shouldCancelTts,
    shouldCaptureResumeBookmark: options.shouldCaptureResumeBookmark,
    resumeGraceWindowMs: options.resumeGraceWindowMs,
    updatedVadSilenceTimeoutMs: options.updatedVadSilenceTimeoutMs,
    confidence: round2(clamp01(options.confidence)),
    reasonCodes: options.reasonCodes,
  };
}

function evaluateNoBargeInTurn(
  snapshot: TurnTakingSignalSnapshot,
  policy: TurnTakingPolicy
): TurnTakingDirective {
  const eou = clamp01(snapshot.semanticCompletionConfidence);
  if (eou >= policy.semanticCompleteThreshold) {
    return makeDirective(snapshot.callId, 'take_turn', {
      shouldCancelTts: false,
      shouldCaptureResumeBookmark: false,
      resumeGraceWindowMs: 0,
      updatedVadSilenceTimeoutMs: 260,
      confidence: eou,
      reasonCodes: ['SEMANTIC_EOU_COMPLETE'],
    });
  }
  return makeDirective(snapshot.callId, 'hold_floor_and_listen', {
    shouldCancelTts: false,
    shouldCaptureResumeBookmark: false,
    resumeGraceWindowMs: 0,
    updatedVadSilenceTimeoutMs: 680,
    confidence: 1 - eou * 0.5,
    reasonCodes: ['SEMANTIC_THOUGHT_INCOMPLETE'],
  });
}

function evaluateActiveBargeIn(
  snapshot: TurnTakingSignalSnapshot,
  policy: TurnTakingPolicy
): TurnTakingDirective {
  const urgency = clamp01(snapshot.callerUrgencyScore);
  const backchannel = clamp01(snapshot.backchannelProbability);
  const progress = clamp01(snapshot.assistantTtsProgressRatio);
  const dampingMs = Math.min(200, Math.max(0, snapshot.consecutiveFalseInterrupts) * 60);
  const effectiveSoftMs = policy.softInterruptDurationMs + dampingMs;

  if (snapshot.isEchoSuspected && urgency < policy.urgentOverrideScore) {
    return makeDirective(snapshot.callId, 'absorb_backchannel', {
      shouldCancelTts: false,
      shouldCaptureResumeBookmark: false,
      resumeGraceWindowMs: 0,
      updatedVadSilenceTimeoutMs: 360,
      confidence: 0.9,
      reasonCodes: ['ACOUSTIC_ECHO_SUPPRESSED'],
    });
  }

  if (urgency >= policy.urgentOverrideScore) {
    return makeDirective(snapshot.callId, 'yield_immediately', {
      shouldCancelTts: true,
      shouldCaptureResumeBookmark: progress < policy.resumeBookmarkMaxProgress,
      resumeGraceWindowMs: 1800,
      updatedVadSilenceTimeoutMs: 320,
      confidence: urgency,
      reasonCodes: ['URGENT_CALLER_OVERRIDE'],
    });
  }

  if (
    backchannel >= policy.backchannelConfidenceThreshold &&
    snapshot.bargeInDurationMs <= policy.maxBackchannelDurationMs
  ) {
    return makeDirective(snapshot.callId, 'absorb_backchannel', {
      shouldCancelTts: false,
      shouldCaptureResumeBookmark: false,
      resumeGraceWindowMs: 0,
      updatedVadSilenceTimeoutMs: 340,
      confidence: backchannel,
      reasonCodes: ['BACKCHANNEL_ABSORBED'],
    });
  }

  if (
    snapshot.bargeInDurationMs >= effectiveSoftMs &&
    snapshot.bargeInDurationMs < policy.hardYieldDurationMs &&
    snapshot.assistantWordsRemainingInClause <= policy.maxFinishClauseWords &&
    progress >= policy.finishClauseMinProgress
  ) {
    return makeDirective(snapshot.callId, 'finish_current_clause', {
      shouldCancelTts: false,
      shouldCaptureResumeBookmark: false,
      resumeGraceWindowMs: 900,
      updatedVadSilenceTimeoutMs: 300,
      confidence: 0.82,
      reasonCodes: ['NEAR_CLAUSE_BOUNDARY'],
    });
  }

  if (snapshot.bargeInDurationMs >= effectiveSoftMs) {
    const reasons = ['SUSTAINED_BARGE_IN'];
    if (snapshot.bargeInDurationMs >= policy.hardYieldDurationMs) {
      reasons.push('HARD_YIELD_DURATION_REACHED');
    }
    return makeDirective(snapshot.callId, 'yield_immediately', {
      shouldCancelTts: true,
      shouldCaptureResumeBookmark: progress < policy.resumeBookmarkMaxProgress,
      resumeGraceWindowMs: 2200,
      updatedVadSilenceTimeoutMs: 350,
      confidence: 0.88,
      reasonCodes: reasons,
    });
  }

  return makeDirective(snapshot.callId, 'absorb_backchannel', {
    shouldCancelTts: false,
    shouldCaptureResumeBookmark: false,
    resumeGraceWindowMs: 0,
    updatedVadSilenceTimeoutMs: 360,
    confidence: 0.7,
    reasonCodes: ['SUB_THRESHOLD_OVERLAP_DAMPED'],
  });
}

/**
 * Evaluates live semantic + acoustic turn-taking telemetry and returns a
 * deterministic floor-control and interruption-recovery directive.
 */
export function evaluateTurnTakingDecision(
  snapshot: TurnTakingSignalSnapshot,
  policy: TurnTakingPolicy = DEFAULT_TURN_TAKING_POLICY
): TurnTakingDirective {
  if (snapshot.bargeInDurationMs <= 0) {
    return evaluateNoBargeInTurn(snapshot, policy);
  }
  return evaluateActiveBargeIn(snapshot, policy);
}
