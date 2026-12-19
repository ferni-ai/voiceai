import { describe, expect, it } from 'vitest';
import {
  createInitialHysteresis,
  createInitialSpeakerTempo,
  evaluateAdaptiveEouPolicy,
  updateSpeakerTempo,
} from '../index.js';

describe('AdaptiveEouPolicy', () => {
  it('commits crisp questions after stable frames and holds on trailing conjunctions/fillers', () => {
    const tempo = createInitialSpeakerTempo(260);
    const first = evaluateAdaptiveEouPolicy(
      {
        transcript: 'Can you check my calendar for tomorrow?',
        pitchTrend: 'rising',
        energy: 0.08,
        silenceDurationMs: 280,
      },
      tempo,
      createInitialHysteresis(),
      { requiredStableFrames: 2 }
    );
    expect(first.probability).toBeGreaterThan(0.85);
    expect(first.action).toBe('hold');
    expect(first.nextHysteresis.consecutiveCommitFrames).toBe(1);

    const second = evaluateAdaptiveEouPolicy(
      {
        transcript: 'Can you check my calendar for tomorrow?',
        pitchTrend: 'rising',
        energy: 0.05,
        silenceDurationMs: 320,
      },
      tempo,
      first.nextHysteresis,
      { requiredStableFrames: 2 }
    );
    expect(second.action).toBe('commit');
    expect(second.recommendedVadMs).toBeLessThan(210);

    const incomplete = evaluateAdaptiveEouPolicy(
      {
        transcript: 'I was thinking about moving because um',
        pitchTrend: 'flat',
        energy: 0.4,
        silenceDurationMs: 200,
      },
      tempo
    );
    expect(incomplete.action).toBe('hold');
    expect(incomplete.probability).toBeLessThan(0.25);
  });

  it('adapts VAD holdback to deliberate speaker tempo and emits backchannel on long thoughtful pauses', () => {
    let slowTempo = createInitialSpeakerTempo();
    slowTempo = updateSpeakerTempo(slowTempo, 480);
    slowTempo = updateSpeakerTempo(slowTempo, 500);
    expect(slowTempo.avgInterPhrasePauseMs).toBeGreaterThan(440);

    const decision = evaluateAdaptiveEouPolicy(
      {
        transcript: 'Yeah I remember that summer',
        pitchTrend: 'flat',
        energy: 0.12,
        silenceDurationMs: 620,
        storyHoldActive: true,
      },
      slowTempo
    );

    expect(decision.speakerTempoFactor).toBeGreaterThan(1.4);
    expect(decision.action).toBe('backchannel');
    expect(decision.signals).toContain('eou:story_hold');
  });

  it('preserves Schmitt-trigger hysteresis commit while probability stays above holdThreshold', () => {
    const committedState = { committed: true, consecutiveCommitFrames: 2 };
    const kept = evaluateAdaptiveEouPolicy(
      {
        transcript: 'Sounds good',
        pitchTrend: 'flat',
        energy: 0.3,
        silenceDurationMs: 120,
      },
      createInitialSpeakerTempo(),
      committedState
    );
    expect(kept.probability).toBeGreaterThan(0.5);
    expect(kept.action).toBe('commit');
  });
});
