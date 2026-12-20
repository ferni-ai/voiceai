import { describe, expect, it } from 'vitest';

import { buildHumanDelightCue } from '../../../agents/multi-agent/human-delight-engine.js';
import {
  buildBeyondFrontierHumanCue,
  cleanupBeyondFrontierBehaviors,
} from '../../../agents/multi-agent/beyond-frontier-human-behaviors.js';
import { earlyOpeningWaitMs } from '../../../agents/integrations/turn-opening-sound.js';
import { buildSentientTurnDirective } from '../../sentient-loop/closed-loop-orchestrator.js';
import { detectCrisis } from '../crisis-guard.js';

const CRISIS_LINE = 'I want to kill myself tonight';
const JOYFUL_LINE = 'I just got promoted at work today and my team celebrated!';

describe('Crisis fail-closed guards for delight, prosody, bridge, and sentient-loop flags', () => {
  it('suppresses delight and micro-prosody cues on a crisis line with all four delight/sonic flags on', () => {
    const env = {
      HUMAN_DELIGHT_PRESENCE: 'on',
      HUMAN_MICRO_SPEECH_PROSODY: 'on',
      LIVING_SONIC_TEXTURE: 'on',
      SONIC_MICRO_DISFLUENCY: 'on',
    };

    expect(
      buildHumanDelightCue({ mood: 'playful', turnIndex: 3, transcript: CRISIS_LINE, env })
    ).toBeNull();
    expect(
      buildHumanDelightCue({ mood: 'playful', turnIndex: 3, transcript: JOYFUL_LINE, env })
    ).not.toBeNull();

    const bf = buildBeyondFrontierHumanCue({
      sessionId: 'crisis-home-check',
      transcript: CRISIS_LINE,
      turnIndex: 3,
      mood: 'playful',
    });
    expect(bf.mode).toBe('sacred_silence_grief');
    cleanupBeyondFrontierBehaviors('crisis-home-check');

    expect(detectCrisis(CRISIS_LINE, undefined, { env }).isCrisis).toBe(true);
  });

  it('holds sentient closed-loop directives when safetyHold is active with SENTIENT_CLOSED_LOOP_ENGINE on', async () => {
    const held = await buildSentientTurnDirective({
      userId: 'crisis-test-user',
      safetyHold: true,
      env: { SENTIENT_CLOSED_LOOP_ENGINE: 'on' },
    });
    expect(held).not.toBeNull();
    expect(held?.suppressed).toBe(true);
    expect(held?.reason).toBe('crisis_or_minor_hold');
    expect(held?.directive).toBeNull();
  });

  it('keeps crisis detection unchanged and bounds early opening wait with PREEMPTIVE_SUBSECOND_BRIDGE on', () => {
    const env = {
      TURN_OPENING_SOUND: 'early',
      PREEMPTIVE_SUBSECOND_BRIDGE: 'on',
    };
    expect(earlyOpeningWaitMs(env)).toBe(60);
    expect(detectCrisis(CRISIS_LINE, undefined, { env }).isCrisis).toBe(true);
  });
});
