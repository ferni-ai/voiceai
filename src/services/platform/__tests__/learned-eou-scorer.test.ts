import { describe, expect, it } from 'vitest';
import { scoreLearnedEouTurn } from '../learned-eou-scorer.js';

describe('learned-eou-scorer', () => {
  it('commits turn immediately on falling pitch, energy decay, and semantic completion', () => {
    const decision = scoreLearnedEouTurn({
      silenceMs: 360,
      pitchSlopeSemitonesPerSec: -4.5,
      energyDropDb: 11,
      semanticCompleteness: 0.92,
      endsWithFiller: false,
      targetGlassToGlassMs: 380,
    });

    expect(decision.action).toBe('yield_and_respond');
    expect(decision.eouProbability).toBeGreaterThanOrEqual(0.72);
    expect(decision.recommendedWaitMs).toBe(0);
    expect(decision.speculativePrefill).toBe(true);
    const budgetSum =
      decision.stageBudgetMs.sttMs +
      decision.stageBudgetMs.llmTtftMs +
      decision.stageBudgetMs.ttsTtfbMs +
      decision.stageBudgetMs.networkMarginMs;
    expect(budgetSum).toBe(380);
  });

  it('holds the floor on trailing hesitation fillers and flat continuation pitch', () => {
    const decision = scoreLearnedEouTurn({
      silenceMs: 420,
      pitchSlopeSemitonesPerSec: 0.3,
      energyDropDb: 1.5,
      semanticCompleteness: 0.35,
      endsWithFiller: true,
    });

    expect(decision.action).toBe('hold_floor');
    expect(decision.eouProbability).toBeLessThan(0.5);
    expect(decision.recommendedWaitMs).toBeGreaterThan(0);
    expect(decision.dominantSignals).toContain('trailing_hesitation_filler');
  });

  it('emits cooperative backchannel on mid-thought pause without filler', () => {
    const decision = scoreLearnedEouTurn({
      silenceMs: 520,
      pitchSlopeSemitonesPerSec: 0.4,
      energyDropDb: 3,
      semanticCompleteness: 0.3,
      endsWithFiller: false,
    });

    expect(decision.action).toBe('emit_backchannel');
  });

  it('distinguishes sustained barge-in from brief overlap during agent speech', () => {
    const brief = scoreLearnedEouTurn({
      silenceMs: 0,
      pitchSlopeSemitonesPerSec: 0,
      energyDropDb: 0,
      semanticCompleteness: 0.2,
      endsWithFiller: false,
      agentCurrentlySpeaking: true,
      overlapMs: 90,
    });
    expect(brief.action).toBe('hold_floor');

    const bargeIn = scoreLearnedEouTurn({
      silenceMs: 0,
      pitchSlopeSemitonesPerSec: 0,
      energyDropDb: 0,
      semanticCompleteness: 0.2,
      endsWithFiller: false,
      agentCurrentlySpeaking: true,
      overlapMs: 280,
    });
    expect(bargeIn.action).toBe('barge_in_yield');
    expect(bargeIn.dominantSignals).toContain('sustained_user_barge_in');
  });
});
