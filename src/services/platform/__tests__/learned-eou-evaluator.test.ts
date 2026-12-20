/**
 * Tests for Semantic + Acoustic End-of-Utterance (EOU) Turn Evaluator
 */

import { describe, it, expect } from 'vitest';
import { evaluateLearnedEouTurns } from '../learned-eou-evaluator.js';

describe('evaluateLearnedEouTurns', () => {
  it('commits complete utterances within sub-400ms response budget', () => {
    const report = evaluateLearnedEouTurns({
      sessionId: 'eou-responsive',
      frames: [
        {
          frameId: 'f1',
          transcriptSoFar: 'Can you remind me to call Mom tomorrow morning?',
          silenceMs: 260,
          pitchSlopeHzPerSec: -40,
          trailingEnergyDb: -42,
          agentSpeaking: false,
        },
      ],
    });

    expect(report.status).toBe('responsive');
    expect(report.commitCount).toBe(1);
    expect(report.frames[0].decision).toBe('commit_turn');
    expect(report.frames[0].recommendedWaitMs).toBeLessThanOrEqual(400);
    expect(report.sub400msEligibleRate).toBe(1);
  });

  it('holds the floor when user pauses mid-clause on a continuation token', () => {
    const report = evaluateLearnedEouTurns({
      sessionId: 'eou-hold',
      frames: [
        {
          frameId: 'f1',
          transcriptSoFar: 'I was thinking we should meet on Friday because',
          silenceMs: 240,
          pitchSlopeHzPerSec: 5,
          trailingEnergyDb: -26,
          agentSpeaking: false,
        },
      ],
    });

    expect(report.holdCount).toBe(1);
    expect(report.frames[0].decision).toBe('hold_floor');
    expect(report.frames[0].reasons).toContain('trailing_continuation_token');
  });

  it('suppresses backchannels and echo during agent speech but triggers barge-in on full interruptions', () => {
    const report = evaluateLearnedEouTurns({
      sessionId: 'eou-duplex',
      frames: [
        {
          frameId: 'f-backchannel',
          transcriptSoFar: 'uh-huh',
          silenceMs: 120,
          pitchSlopeHzPerSec: 0,
          trailingEnergyDb: -25,
          agentSpeaking: true,
        },
        {
          frameId: 'f-echo',
          transcriptSoFar: 'wait stop talking',
          silenceMs: 80,
          pitchSlopeHzPerSec: 0,
          trailingEnergyDb: -22,
          agentSpeaking: true,
          echoConfidence: 0.9,
        },
        {
          frameId: 'f-barge',
          transcriptSoFar: 'Actually hold on change that to Tuesday',
          silenceMs: 50,
          pitchSlopeHzPerSec: 10,
          trailingEnergyDb: -18,
          agentSpeaking: true,
          echoConfidence: 0.1,
        },
      ],
    });

    expect(report.suppressedBackchannelCount).toBe(2);
    expect(report.bargeInCount).toBe(1);
    expect(report.frames[0].decision).toBe('suppress_backchannel');
    expect(report.frames[1].decision).toBe('suppress_backchannel');
    expect(report.frames[2].decision).toBe('barge_in');
  });

  it('handles empty frame batches cleanly', () => {
    const report = evaluateLearnedEouTurns({ sessionId: 'eou-empty', frames: [] });
    expect(report.status).toBe('empty');
    expect(report.frameCount).toBe(0);
  });
});
