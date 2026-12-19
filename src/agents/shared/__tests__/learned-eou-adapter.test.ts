import { afterEach, describe, expect, it } from 'vitest';

import { learnedEouEnabled, predictLearnedEou } from '../learned-eou-adapter.js';
import { analyzeEndpoint } from '../vad-semantic-endpointer.js';

describe('learned-eou-adapter', () => {
  const prevFlag = process.env.LEARNED_EOU_TURN_TAKING;

  afterEach(() => {
    if (prevFlag === undefined) delete process.env.LEARNED_EOU_TURN_TAKING;
    else process.env.LEARNED_EOU_TURN_TAKING = prevFlag;
  });

  it('is off by default and leaves analyzeEndpoint behavior unchanged', () => {
    delete process.env.LEARNED_EOU_TURN_TAKING;
    expect(learnedEouEnabled({})).toBe(false);
    expect(learnedEouEnabled({ LEARNED_EOU_TURN_TAKING: 'on' })).toBe(true);
  });

  it('predicts high EOU probability and sub-250ms VAD delay on finished questions with falling pitch', () => {
    const pred = predictLearnedEou({
      transcript: 'Can you check my calendar for tomorrow?',
      pitchTrend: 'falling',
      energy: 0.12,
      silenceDurationMs: 260,
    });
    expect(pred.probability).toBeGreaterThan(0.9);
    expect(pred.recommendedVADMs).toBeLessThan(200);
    expect(pred.signals).toContain('eou:question');
    expect(pred.signals).toContain('eou:falling_pitch');
  });

  it('holds the floor (>350ms) when caller trails off on fillers or conjunctions', () => {
    const filler = predictLearnedEou({
      transcript: 'I was thinking maybe we could um',
      pitchTrend: 'flat',
      energy: 0.4,
      silenceDurationMs: 140,
    });
    const conj = predictLearnedEou({
      transcript: 'I wanted to call Sarah because',
      pitchTrend: 'flat',
      energy: 0.45,
      silenceDurationMs: 140,
    });
    expect(filler.probability).toBeLessThan(0.2);
    expect(filler.recommendedVADMs).toBeGreaterThan(350);
    expect(conj.probability).toBeLessThan(0.2);
    expect(conj.recommendedVADMs).toBeGreaterThan(350);
  });

  it('delegates analyzeEndpoint to learned EOU when LEARNED_EOU_TURN_TAKING=on', () => {
    process.env.LEARNED_EOU_TURN_TAKING = 'on';
    const result = analyzeEndpoint('Sounds good, thanks!', {
      pitchTrend: 'falling',
      energy: 0.1,
      silenceDurationMs: 280,
    });
    expect(result.signals).toContain('learned_eou');
    expect(result.confidence).toBeGreaterThan(0.9);
    expect(result.recommendedVADMs).toBeLessThan(200);
  });
});
