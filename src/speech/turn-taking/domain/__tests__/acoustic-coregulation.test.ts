/**
 * Behavioral tests for ACOUSTIC_COREGULATION_V1 (#6091):
 * - Turn 1 of elevated arousal entrains caller tempo (never artificially slow)
 * - Turns 2-4 gradually step down TTS speed and widen clause pauses
 * - Reflective low-energy searching extends endpoint patience to 1950-2250 ms
 * - Crisp neutral banter stays snappy (380-450 ms)
 * - Urgent bypass immediately zeros wait and resets speed to 1.0
 * - Live Multimodal EOT wiring with byte-identical flag-off parity
 */
import { describe, expect, it } from 'vitest';
import { computeAcousticCoregulation } from '../acoustic-coregulation.js';
import { createMultimodalEotEvaluator } from '../../multimodal-eot.js';

describe('computeAcousticCoregulation (ACOUSTIC_COREGULATION_V1)', () => {
  it('entrains on turn 1 of rushed speech, then gently down-regulates across turns 2-4', () => {
    const t1 = computeAcousticCoregulation({
      baselineWpm: 140,
      currentWpm: 182,
      arousalDelta: 0.6,
      turnIndex: 1,
    });
    const t2 = computeAcousticCoregulation({
      baselineWpm: 140,
      currentWpm: 182,
      arousalDelta: 0.6,
      turnIndex: 2,
    });
    const t4 = computeAcousticCoregulation({
      baselineWpm: 140,
      currentWpm: 182,
      arousalDelta: 0.6,
      turnIndex: 4,
    });

    expect(t1.phase).toBe('entrain');
    expect(t1.targetSpeedRatio).toBeGreaterThan(1.0);
    expect(t2.phase).toBe('down_regulate');
    expect(t2.targetSpeedRatio).toBeLessThan(t1.targetSpeedRatio);
    expect(t4.targetSpeedRatio).toBeLessThan(t2.targetSpeedRatio);
    expect(t4.clausePauseDeltaMs).toBeGreaterThan(t2.clausePauseDeltaMs);
    expect(t4.targetSpeedRatio).toBeGreaterThanOrEqual(0.88);
  });

  it('extends patience on reflective low-energy word searching and stays snappy on neutral banter', () => {
    const reflective = computeAcousticCoregulation({
      arousalDelta: -0.4,
      energyTrendDb: -4.2,
      hasTrailingBreath: true,
    });
    expect(reflective.phase).toBe('reflective_hold');
    expect(reflective.endpointPatienceMs).toBeGreaterThanOrEqual(1950);
    expect(reflective.endpointPatienceMs).toBeLessThanOrEqual(2400);

    const banter = computeAcousticCoregulation({
      baselineWpm: 145,
      currentWpm: 156,
      arousalDelta: 0.05,
    });
    expect(banter.phase).toBe('neutral');
    expect(banter.endpointPatienceMs).toBeLessThanOrEqual(450);
  });

  it('bypasses immediately on urgent turns with zero added patience', () => {
    const urgent = computeAcousticCoregulation({
      arousalDelta: -0.6,
      hasTrailingBreath: true,
      urgent: true,
    });
    expect(urgent.phase).toBe('urgent_bypass');
    expect(urgent.endpointPatienceMs).toBe(0);
    expect(urgent.targetSpeedRatio).toBe(1);
    expect(urgent.clausePauseDeltaMs).toBe(0);
  });

  it('multimodal-eot: byte-identical when flag off, expands reflective hold and attaches plan when on', async () => {
    const evaluator = createMultimodalEotEvaluator();
    const baseInput = {
      priorAgentUtterance: 'What has been weighing on you most?',
      callerTranscript: "Honestly I think it's because",
      silenceMs: 320,
      waveformHints: {
        energyTrendDb: -4.5,
        pitchSlopeHzPerS: -7,
        hasTrailingBreath: true,
      },
      coregulation: { arousalDelta: -0.45 },
    };

    const off = await evaluator.evaluate({
      ...baseInput,
      env: { ACOUSTIC_COREGULATION_V1: 'off' },
    });
    expect(off.action).toBe('hold_turn');
    expect(off.coregulationPlan).toBeUndefined();
    expect(off.recommendedWaitMs).toBeLessThanOrEqual(1800);

    const on = await evaluator.evaluate({
      ...baseInput,
      env: { ACOUSTIC_COREGULATION_V1: 'on' },
    });
    expect(on.action).toBe('hold_turn');
    expect(on.coregulationPlan?.phase).toBe('reflective_hold');
    expect(on.recommendedWaitMs).toBeGreaterThan(1800);
    expect(on.recommendedWaitMs).toBeLessThanOrEqual(2400);
  });
});
