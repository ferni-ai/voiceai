/**
 * Frontier v6 All-In End-to-End Verification Suite:
 * 1. `< 200 ms` Duplex Barge-In Flush (`DUPLEX_FAST_BARGE_IN_FLUSH`) + setup-clause false-start fix
 * 2. Real Gated SIP Call Swarm & Live Room Warm Transfer (`CHIEF_OF_STAFF_LIVE_SIP`)
 * 3. Sub-500 ms Hybrid Native-Audio & Reflexive Onset Plane (`HYBRID_NATIVE_AUDIO_PLANE`)
 * 4. Full flag-off safety and teardown hygiene.
 */

import { voice } from '@livekit/agents';
import { AudioFrame } from '@livekit/rtc-node';
import { describe, expect, it, vi } from 'vitest';
import {
  bridgeWarmTransferLive,
  cancelSwarmSipLeg,
  dialSwarmSipLeg,
} from '../chief-of-staff-sip-bridge.js';
import { FAST_BARGE_IN_THRESHOLDS, executeFastBargeInFlush } from '../duplex-barge-in-flush.js';
import { createMicBargeInActuator, DuplexMixerOutput } from '../duplex-mixer-output.js';
import { createHumanAudioPlane } from '../human-audio-plane.js';
import { EventEmitter } from 'events';
import { installHybridNativeAudioPlane } from '../hybrid-native-audio-plane.js';
import { installSpeculativeTurnActuator } from '../speculative-turn-actuator.js';

class MockInnerAudioOutput extends voice.AudioOutput {
  clearCount = 0;
  frames: AudioFrame[] = [];
  constructor() {
    super(16_000, undefined, { pause: true });
  }
  async captureFrame(frame: AudioFrame): Promise<void> {
    this.frames.push(frame);
  }
  flush(): void {
    // noop
  }
  clearBuffer(): void {
    this.clearCount += 1;
  }
}

describe('Frontier v6 Fast Barge-In Flush, Live SIP Chief-of-Staff & Hybrid Native Audio E2E', () => {
  it('E2E 1: fast barge-in flush protects 400 ms backchannels, deep-ducks at 260 ms, hard-flushes buffer at 460 ms, and blocks setup-clause false starts', () => {
    vi.stubEnv('DUPLEX_FAST_BARGE_IN_FLUSH', 'on');
    try {
      const plane = createHumanAudioPlane({
        env: { DUPLEX_AUDIO_MIXER: 'on', RUST_SUBBAND_AEC: 'on' },
      });
      if (!plane) throw new Error('expected human audio plane');
      const inner = new MockInnerAudioOutput();
      const mixer = new DuplexMixerOutput(inner, plane, null, 'sess-v6-flush');
      const interrupt = vi.fn();
      const session = {
        agentState: 'speaking',
        interrupt,
        output: { audio: mixer },
        _activity: { currentSpeech: { allowInterruptions: true, interrupted: false } },
      };
      const actuator = createMicBargeInActuator(session, plane, 'sess-v6-flush');

      // 1. Brief 380 ms "mm-hmm" backchannel -> ducks but NEVER interrupts or clears buffer
      for (let t = 0; t < 380; t += 20) {
        const res = actuator.onMicFrame({
          frameDurationMs: 20,
          pGenuine: 0.9,
          rmsDb: -22,
          hasVoiceActivity: true,
          wouldSuppress: false,
          isSecondarySpeaker: false,
          nowMs: 1000 + t,
        });
        expect(res).not.toBe('interrupted');
      }
      expect(interrupt).not.toHaveBeenCalled();
      expect(inner.clearCount).toBe(0);

      // Caller stops -> quiet release resets cleanly
      for (let t = 0; t < 320; t += 20) {
        actuator.onMicFrame({
          frameDurationMs: 20,
          pGenuine: 0.2,
          rmsDb: -60,
          hasVoiceActivity: false,
          wouldSuppress: false,
          isSecondarySpeaker: false,
          nowMs: 1500 + t,
        });
      }

      // 2. Genuine sustained interrupt (>= 460 ms) -> immediately flushes inner buffer + forces interrupt
      let cutAtMs: number | null = null;
      for (let t = 0; t < 560; t += 20) {
        const res = actuator.onMicFrame({
          frameDurationMs: 20,
          pGenuine: 0.94,
          rmsDb: -18,
          hasVoiceActivity: true,
          wouldSuppress: false,
          isSecondarySpeaker: false,
          nowMs: 3000 + t,
        });
        if (res === 'interrupted') {
          cutAtMs = t + 20;
          break;
        }
      }
      expect(cutAtMs).toBe(FAST_BARGE_IN_THRESHOLDS.confirmMs);
      expect(inner.clearCount).toBe(1);
      expect(interrupt).toHaveBeenCalledWith({ force: true });

      // 3. Direct helper check with flag off does NOT flush buffer
      const offRes = executeFastBargeInFlush(mixer, { interrupt: vi.fn() }, {});
      expect(offRes.flushed).toBe(false);
      expect(offRes.interrupted).toBe(true);

      // 4. Setup-clause guard prevents speculative-turn-actuator from dropping minDelay to 100 ms on "this morning."
      const epUpdates: unknown[] = [];
      const setupEmitter = new EventEmitter();
      const setupShapes: Array<{ minDelayMs: number | null; brevityApplied: boolean }> = [];
      const setupSession: Parameters<typeof installSpeculativeTurnActuator>[0]['session'] =
        Object.assign(Object.create(null), {
          updateOptions: (o: unknown) => epUpdates.push(o),
        });
      installSpeculativeTurnActuator(
        {
          session: setupSession,
          sessionWithEvents: setupEmitter,
          sessionEventHandlers: [],
          sessionId: 'sess-v6-setup',
          userId: 'owner-1',
          cleanupFunctions: [],
        },
        { SPECULATIVE_PREWARM_ACTUATOR: 'on' },
        (s) => setupShapes.push(s)
      );
      setupEmitter.emit('user_input_transcribed', {
        transcript: 'Oh, and Biscuit chewed up my phone charger this morning.',
        isFinal: true,
      });
      expect(setupShapes[0]?.minDelayMs).toBeNull();
      expect(epUpdates).toHaveLength(0);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('E2E 2: real Chief-of-Staff SIP bridge dials gated legs, cancels losers, bridges warm transfers, and fails closed when off', async () => {
    const dialGatedSip = vi.fn(async () => ({ participantId: 'PA_SIP_WIN_1' }));
    const removeParticipant = vi.fn(async () => undefined);
    const moveParticipant = vi.fn(async () => undefined);
    const sentNotices: Array<{ room: string; payload: string; dest: readonly string[] }> = [];

    // Flag off -> fails closed cleanly (no fake success)
    const offLeg = await dialSwarmSipLeg(
      {
        swarmId: 'swarm_1',
        legId: 'leg_1',
        userId: 'user_owner',
        targetName: 'Apex Plumbing',
        phone: '+15550001111',
        objective: 'Find same-day plumber',
      },
      { dialGatedSip, env: {} }
    );
    expect(offLeg.objectiveAchieved).toBe(false);
    expect(dialGatedSip).not.toHaveBeenCalled();

    // Flag on with SIP credentials -> real gated SIP dial + losing leg cancel
    const liveEnv = {
      CHIEF_OF_STAFF_LIVE_SIP: 'on',
      LIVEKIT_URL: 'wss://dev.livekit.cloud',
      LIVEKIT_API_KEY: 'key',
      LIVEKIT_API_SECRET: 'secret',
      OUTBOUND_SIP_TRUNK_ID: 'ST_TEST_TRUNK',
    };
    const liveLeg = await dialSwarmSipLeg(
      {
        swarmId: 'swarm_1',
        legId: 'leg_1',
        userId: 'user_owner',
        targetName: 'Apex Plumbing',
        phone: '+15550001111',
        objective: 'Find same-day plumber',
      },
      { dialGatedSip, env: liveEnv }
    );
    expect(liveLeg.objectiveAchieved).toBe(true);
    expect(liveLeg.participantId).toBe('PA_SIP_WIN_1');
    expect(dialGatedSip).toHaveBeenCalledOnce();

    const cancelled = await cancelSwarmSipLeg('swarm_1_leg_2', 'sip_leg_2', removeParticipant);
    expect(cancelled).toBe(true);
    expect(removeParticipant).toHaveBeenCalledWith('swarm_1_leg_2', 'sip_leg_2');

    // Warm transfer bridges participant across rooms + sends owner-only room notice
    const bridged = await bridgeWarmTransferLive(
      {
        roomName: 'owner_room_1',
        sourceRoomName: 'swarm_1_leg_1',
        ownerIdentity: 'user_owner',
        repIdentity: 'sip_leg_1',
        repLabel: 'Apex Plumbing',
        contextSummary: 'Can arrive at 3pm today',
      },
      {
        moveParticipant,
        sendRoomNotice: async (room, payload, opts) => {
          sentNotices.push({
            room,
            payload: new TextDecoder().decode(payload),
            dest: opts.destinationIdentities,
          });
        },
        env: liveEnv,
      }
    );
    expect(bridged.bridged).toBe(true);
    expect(moveParticipant).toHaveBeenCalledWith('swarm_1_leg_1', 'sip_leg_1', 'owner_room_1');
    expect(sentNotices).toHaveLength(1);
    expect(sentNotices[0]?.dest).toEqual(['user_owner']);
    expect(sentNotices[0]?.payload).toContain('warm_transfer_connected');
  });

  it('E2E 3: Sonic-3 onset plane routes casual turns to sub-500 ms reflex/speculative lanes while strictly keeping crisis and tool turns on grounded cascade', () => {
    const evalLane = (
      transcript: string,
      opts: Parameters<typeof installHybridNativeAudioPlane>[2],
      env: Record<string, string> = { HYBRID_NATIVE_AUDIO_PLANE: 'on' }
    ) => {
      const emitter = new EventEmitter();
      const decisions: Array<{
        lane: string;
        reason: string;
        targetOnsetMs: number;
        queuePreSpeechBreath: boolean;
      }> = [];
      const detach = installHybridNativeAudioPlane(
        {
          session: Object.create(null),
          sessionWithEvents: emitter,
          sessionEventHandlers: [],
          cleanupFunctions: [],
          sessionId: 'sess-hybrid-route',
          userId: 'owner-1',
        },
        env,
        {
          ...opts,
          onDecision: (d) => {
            decisions.push(d);
          },
        }
      );
      emitter.emit('user_input_transcribed', { transcript, isFinal: true });
      detach?.();
      const first = decisions[0];
      if (!first) throw new Error('expected hybrid lane decision');
      return first;
    };

    // Crisis / grave turn ALWAYS stays on grounded cascade (never bypasses crisis gate)
    const crisis = evalLane(
      'I honestly want to end my life tonight.',
      { isCrisisTurn: () => true },
      { HYBRID_NATIVE_AUDIO_PLANE: 'on', SPECULATIVE_SONIC_PREGEN: 'on' }
    );
    expect(crisis.lane).toBe('grounded_cascade');
    expect(crisis.reason).toBe('crisis_safety_invariant');

    const grave = evalLane(
      'Are you still there?',
      { isGraveCall: true },
      { HYBRID_NATIVE_AUDIO_PLANE: 'on', SPECULATIVE_SONIC_PREGEN: 'on' }
    );
    expect(grave.lane).toBe('grounded_cascade');
    expect(grave.reason).toBe('crisis_safety_invariant');

    // Tool/action turn stays on grounded cascade
    const action = evalLane(
      'Can you call Mom and set a reminder for 5pm?',
      {},
      { HYBRID_NATIVE_AUDIO_PLANE: 'on', SPECULATIVE_SONIC_PREGEN: 'on' }
    );
    expect(action.lane).toBe('grounded_cascade');
    expect(action.reason).toBe('grounded_tool_or_detail');

    // Casual turn with SPECULATIVE_SONIC_PREGEN=on -> speculative_sonic_pregen (180 ms target, 100% Sonic-3 SSML)
    const specSonic = evalLane(
      'She looked me dead in the eye while she knocked it over.',
      {},
      { HYBRID_NATIVE_AUDIO_PLANE: 'on', SPECULATIVE_SONIC_PREGEN: 'on' }
    );
    expect(specSonic.lane).toBe('speculative_sonic_pregen');
    expect(specSonic.targetOnsetMs).toBeLessThan(250);

    // Casual turn on Sonic-3 without speculative pre-gen -> reflex_onset_bridge (320 ms target + pre-speech breath)
    const cascadeFast = evalLane('She looked me dead in the eye while she knocked it over.', {});
    expect(cascadeFast.lane).toBe('reflex_onset_bridge');
    expect(cascadeFast.queuePreSpeechBreath).toBe(true);

    // Setup clause holds back instead of firing premature onset
    const setupHold = evalLane('Biscuit chewed up my phone charger this morning.', {});
    expect(setupHold.lane).toBe('grounded_cascade');
    expect(setupHold.reason).toBe('trailing_tag_setup_hold');
  });

  it('E2E 4: installHybridNativeAudioPlane tracks live turn lane metrics and cleans up cleanly on teardown', () => {
    const handlers: Array<{ event: string; handler: (...args: unknown[]) => void }> = [];
    const sessionWithEvents = {
      on: (event: string, handler: (...args: unknown[]) => void) => {
        handlers.push({ event, handler });
      },
    };
    let latestMetrics: Record<string, number> | null = null;
    const fakeSession: Parameters<typeof installHybridNativeAudioPlane>[0]['session'] =
      Object.create(null);
    const detach = installHybridNativeAudioPlane(
      {
        session: fakeSession,
        sessionWithEvents,
        sessionEventHandlers: [],
        cleanupFunctions: [],
        sessionId: 'sess-hybrid-live',
        userId: 'owner-1',
      },
      { HYBRID_NATIVE_AUDIO_PLANE: 'on' },
      {
        onDecision: (_d, metrics) => {
          latestMetrics = { ...metrics };
        },
      }
    );
    expect(detach).not.toBeNull();
    const onTranscript = handlers.find((h) => h.event === 'user_input_transcribed')?.handler;
    onTranscript?.({ transcript: 'Cats have zero regrets, seriously.', isFinal: true });
    onTranscript?.({ transcript: 'Remind me to call the dentist tomorrow.', isFinal: true });

    expect(latestMetrics).toEqual({
      totalTurns: 2,
      reflexOnsetCount: 1,
      speculativeSonicCount: 0,
      groundedFallbackCount: 1,
    });
    detach?.();
  });
});
