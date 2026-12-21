import { EventEmitter } from 'node:events';
import { describe, expect, it, vi } from 'vitest';

import { buildHumanDelightCue } from '../../../agents/multi-agent/human-delight-engine.js';
import {
  buildBeyondFrontierHumanCue,
  cleanupBeyondFrontierBehaviors,
} from '../../../agents/multi-agent/beyond-frontier-human-behaviors.js';
import {
  attachTurnOpeningSound,
  earlyOpeningWaitMs,
} from '../../../agents/integrations/turn-opening-sound.js';
import {
  noteCrisisVerdictPending,
  signalCrisisDecision,
} from '../../../agents/safety/crisis-gate-signal.js';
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
    // The safety kernel owns a crisis turn: no frontier cue or word cap at all.
    expect(bf).toBeNull();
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

  it('suppresses and cuts early opening sound on crisis turns with PREEMPTIVE_SUBSECOND_BRIDGE on', () => {
    vi.useFakeTimers();
    vi.stubEnv('TURN_OPENING_SOUND', 'early');
    vi.stubEnv('PREEMPTIVE_SUBSECOND_BRIDGE', 'on');
    vi.stubEnv('CRISIS_NO_OPENING_SOUND', 'on');
    try {
      const waitMs = earlyOpeningWaitMs();
      expect(waitMs).toBe(60);

      // 1. Pending crisis verdict at the halved 60 ms wait -> no opening sound plays.
      const heldSession = new EventEmitter();
      let heldPlays = 0;
      const detachHeld = attachTurnOpeningSound(
        heldSession,
        {
          playClip: () => {
            heldPlays += 1;
            return true;
          },
          lastPlayedAt: () => -10_000,
          cancelFresh: () => true,
        },
        () => 'I had a really hard night and feel hopeless',
        () => false,
        { waitMs: waitMs!, replyTextSince: () => false, clipMs: () => 220, holdReply: () => {} }
      );
      noteCrisisVerdictPending(heldSession, new Promise<void>(() => {}));
      heldSession.emit('user_state_changed', { newState: 'speaking' });
      vi.advanceTimersByTime(1000);
      heldSession.emit('user_state_changed', { newState: 'listening' });
      heldSession.emit('agent_state_changed', { newState: 'thinking' });
      vi.advanceTimersByTime(80);
      expect(heldPlays).toBe(0);
      detachHeld();

      // 2. Late crisis decision arriving after the 60 ms opener -> opener is cut & reply hold released.
      const cutSession = new EventEmitter();
      let cutPlays = 0;
      let cuts = 0;
      let lastHold = -1;
      const detachCut = attachTurnOpeningSound(
        cutSession,
        {
          playClip: () => {
            cutPlays += 1;
            return true;
          },
          lastPlayedAt: () => -10_000,
          cancelFresh: () => {
            cuts += 1;
            return true;
          },
        },
        () => 'I had a really rough night and feel hopeless',
        () => false,
        {
          waitMs: waitMs!,
          replyTextSince: () => false,
          clipMs: () => 220,
          holdReply: (ms) => {
            lastHold = ms;
          },
        }
      );
      cutSession.emit('user_state_changed', { newState: 'speaking' });
      vi.advanceTimersByTime(1000);
      cutSession.emit('user_state_changed', { newState: 'listening' });
      cutSession.emit('agent_state_changed', { newState: 'thinking' });
      vi.advanceTimersByTime(65);
      expect(cutPlays).toBe(1);
      expect(lastHold).toBe(220);

      vi.advanceTimersByTime(40);
      signalCrisisDecision(cutSession, 'replace');
      expect(cuts).toBe(1);
      expect(lastHold).toBe(0);
      detachCut();
    } finally {
      vi.useRealTimers();
      vi.unstubAllEnvs();
    }
  });
});
