import { describe, expect, it } from 'vitest';
import {
  evaluateTurnTakingDecision,
  type TurnTakingSignalSnapshot,
} from '../turn-taking-arbiter.js';

describe('evaluateTurnTakingDecision', () => {
  it('absorbs supportive backchannels without cancelling active TTS', () => {
    const snapshot: TurnTakingSignalSnapshot = {
      callId: 'call-backchannel',
      bargeInDurationMs: 320,
      semanticCompletionConfidence: 0.4,
      backchannelProbability: 0.88,
      assistantTtsProgressRatio: 0.45,
      assistantWordsRemainingInClause: 9,
      callerUrgencyScore: 0.1,
      isEchoSuspected: false,
      consecutiveFalseInterrupts: 0,
    };

    const directive = evaluateTurnTakingDecision(snapshot);
    expect(directive.action).toBe('absorb_backchannel');
    expect(directive.shouldCancelTts).toBe(false);
    expect(directive.shouldCaptureResumeBookmark).toBe(false);
    expect(directive.reasonCodes).toContain('BACKCHANNEL_ABSORBED');
  });

  it('finishes the active clause cleanly when a soft interrupt arrives near a boundary', () => {
    const snapshot: TurnTakingSignalSnapshot = {
      callId: 'call-clause',
      bargeInDurationMs: 360,
      semanticCompletionConfidence: 0.3,
      backchannelProbability: 0.2,
      assistantTtsProgressRatio: 0.78,
      assistantWordsRemainingInClause: 3,
      callerUrgencyScore: 0.35,
      isEchoSuspected: false,
      consecutiveFalseInterrupts: 0,
    };

    const directive = evaluateTurnTakingDecision(snapshot);
    expect(directive.action).toBe('finish_current_clause');
    expect(directive.shouldCancelTts).toBe(false);
    expect(directive.reasonCodes).toContain('NEAR_CLAUSE_BOUNDARY');
  });

  it('yields immediately and captures a resume bookmark on sustained or urgent barge-in', () => {
    const snapshot: TurnTakingSignalSnapshot = {
      callId: 'call-yield',
      bargeInDurationMs: 780,
      semanticCompletionConfidence: 0.25,
      backchannelProbability: 0.1,
      assistantTtsProgressRatio: 0.4,
      assistantWordsRemainingInClause: 12,
      callerUrgencyScore: 0.5,
      isEchoSuspected: false,
      consecutiveFalseInterrupts: 0,
    };

    const directive = evaluateTurnTakingDecision(snapshot);
    expect(directive.action).toBe('yield_immediately');
    expect(directive.shouldCancelTts).toBe(true);
    expect(directive.shouldCaptureResumeBookmark).toBe(true);
    expect(directive.reasonCodes).toContain('HARD_YIELD_DURATION_REACHED');
  });

  it('holds the floor with a wider VAD timeout when caller thought is semantically incomplete', () => {
    const incomplete: TurnTakingSignalSnapshot = {
      callId: 'call-eou-hold',
      bargeInDurationMs: 0,
      semanticCompletionConfidence: 0.32,
      backchannelProbability: 0,
      assistantTtsProgressRatio: 0,
      assistantWordsRemainingInClause: 0,
      callerUrgencyScore: 0.1,
      isEchoSuspected: false,
      consecutiveFalseInterrupts: 0,
    };

    const holdDirective = evaluateTurnTakingDecision(incomplete);
    expect(holdDirective.action).toBe('hold_floor_and_listen');
    expect(holdDirective.updatedVadSilenceTimeoutMs).toBe(680);

    const completeDirective = evaluateTurnTakingDecision({
      ...incomplete,
      callId: 'call-eou-take',
      semanticCompletionConfidence: 0.91,
    });
    expect(completeDirective.action).toBe('take_turn');
    expect(completeDirective.updatedVadSilenceTimeoutMs).toBe(260);
  });
});
