import { describe, expect, it } from 'vitest';
import { arbitrateSemanticEou } from '../semantic-eou-arbiter.js';

describe('semantic-eou-arbiter', () => {
  it('commits turn immediately under 400ms on high semantic completeness and falling prosody', () => {
    const decision = arbitrateSemanticEou({
      partialTranscript: 'Can you move my dentist appointment to Thursday afternoon?',
      silenceDurationMs: 220,
      semanticCompletenessProb: 0.94,
      pitchSlopeHzPerSec: -38,
      trailingEnergyDb: -52,
      vadSpeechProb: 0.05,
      agentCurrentlySpeaking: false,
    });

    expect(decision.action).toBe('commit_turn_now');
    expect(decision.recommendedWaitMs).toBe(0);
    expect(decision.meetsSub400MsTarget).toBe(true);
    expect(decision.rationale).toContain('high_semantic_completeness');
  });

  it('holds the floor when user ends on a trailing conjunction or filler word', () => {
    const decision = arbitrateSemanticEou({
      partialTranscript: 'I was thinking we could go to the park and',
      silenceDurationMs: 260,
      semanticCompletenessProb: 0.32,
      pitchSlopeHzPerSec: 12,
      trailingEnergyDb: -34,
      vadSpeechProb: 0.2,
      agentCurrentlySpeaking: false,
    });

    expect(decision.action).toBe('hold_floor_listening');
    expect(decision.rationale).toContain('trailing_conjunction_or_filler_hold');
  });

  it('treats short affirmative cues during agent speech as backchannels without stopping TTS', () => {
    const decision = arbitrateSemanticEou({
      partialTranscript: 'mm-hmm.',
      silenceDurationMs: 40,
      semanticCompletenessProb: 0.7,
      pitchSlopeHzPerSec: -5,
      trailingEnergyDb: -30,
      vadSpeechProb: 0.65,
      agentCurrentlySpeaking: true,
    });

    expect(decision.action).toBe('treat_as_backchannel');
    expect(decision.recommendedWaitMs).toBe(0);
  });

  it('triggers barge_in_yield_floor on substantive interruption while agent is speaking', () => {
    const decision = arbitrateSemanticEou({
      partialTranscript: 'Wait actually stop',
      silenceDurationMs: 10,
      semanticCompletenessProb: 0.5,
      pitchSlopeHzPerSec: 8,
      trailingEnergyDb: -22,
      vadSpeechProb: 0.85,
      agentCurrentlySpeaking: true,
    });

    expect(decision.action).toBe('barge_in_yield_floor');
    expect(decision.rationale).toContain('sustained_user_barge_in');
  });
});
