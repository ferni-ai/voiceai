/**
 * Frontier v48 Aliveness, Detail-Request Guard, Setup-Clause Protection & p75 Elasticity Tests:
 * 1. Multi-sentence detail requests ("My sister's birthday is next week. She loves hiking and old
 *    movies. Give me three gift ideas...") never pre-tighten to 60 ms mid-utterance while
 *    `user_state_changed: speaking` and immediately clear short-turn rhythm cues.
 * 2. Final setup clauses ("Oh, and Biscuit chewed up my phone charger this morning.") never
 *    clobber Smart-Turn's 1,200 ms hold with a 60 ms or 380 ms override (0 audible false starts).
 * 3. Turn 3 elastic stretch (32-46 words for `vsHuman` `p75: 30-60`) + `[laughter]` cue under
 *    `LIVING_SONIC_TEXTURE=on` is never contradicted by `short_punch`.
 */

import { EventEmitter } from 'node:events';
import { describe, expect, it, vi } from 'vitest';
import { cleanupSessionFrontierRuntime, getSessionRhythmCue } from '../frontier-voice-runtime.js';
import { buildHumanMicroSpeechDirective } from '../human-micro-speech.js';
import { installPreemptiveSubsecondBridge } from '../preemptive-subsecond-bridge.js';
import { attachSmartTurnVadEot } from '../smart-turn-vad-eot.js';
import { installSpeculativeTurnActuator } from '../speculative-turn-actuator.js';

describe('Frontier v48 — Detail-Request Guard, Setup-Hold Protection & p75 Aliveness', () => {
  it('never splits multi-sentence detail request mid-speech and clears brevity cue for 3 gift ideas', () => {
    const sid = 'sess-v48-detail-guard';
    const emitter = new EventEmitter();
    const appliedDelays: number[] = [];
    const session: Parameters<typeof installSpeculativeTurnActuator>[0]['session'] = Object.assign(
      Object.create(null),
      {
        agentState: 'listening',
        userData: { personaId: 'ferni' },
        updateOptions: (opts: { turnHandling: { endpointing: { minDelay: number } } }) => {
          appliedDelays.push(opts.turnHandling.endpointing.minDelay);
        },
      }
    );
    const env = {
      SPECULATIVE_PREWARM_ACTUATOR: 'on',
      PREEMPTIVE_SUBSECOND_BRIDGE: 'on',
      LIVING_SONIC_TEXTURE: 'on',
      HUMAN_MICRO_SPEECH_PROSODY: 'on',
    };
    const input = {
      session,
      sessionWithEvents: emitter,
      sessionEventHandlers: [],
      sessionId: sid,
      userId: 'u-v48',
      cleanupFunctions: [],
    };
    installSpeculativeTurnActuator(input, env);
    const detach = installPreemptiveSubsecondBridge(
      input,
      () => ({ hasTrailingInhale: false, vapEndProb: 0.72 }),
      env
    );

    // Caller begins speaking multi-sentence Turn 1
    emitter.emit('user_state_changed', { newState: 'speaking' });
    emitter.emit('user_input_transcribed', {
      transcript: "My sister's birthday is next week.",
      isFinal: false,
    });
    emitter.emit('user_input_transcribed', {
      transcript: "My sister's birthday is next week. She loves hiking and old movies.",
      isFinal: false,
    });
    // Must NEVER drop minDelay to 60 ms while caller is actively mid-utterance
    expect(appliedDelays).not.toContain(60);

    // Third sentence arrives requesting explicit detail -> clears rhythm cue and restores delay
    emitter.emit('user_input_transcribed', {
      transcript:
        "My sister's birthday is next week. She loves hiking and old movies. Give me three gift ideas and tell me why each one would fit her.",
      isFinal: false,
    });
    expect(getSessionRhythmCue(sid)).toBeNull();
    emitter.emit('user_state_changed', { newState: 'listening' });
    emitter.emit('user_input_transcribed', {
      transcript:
        "My sister's birthday is next week. She loves hiking and old movies. Give me three gift ideas and tell me why each one would fit her.",
      isFinal: true,
    });
    expect(getSessionRhythmCue(sid)).toBeNull();
    expect(appliedDelays.at(-1)).toBeGreaterThanOrEqual(300);

    detach?.();
    cleanupSessionFrontierRuntime(sid);
  });

  it('protects Smart-Turn 1200ms setup hold on isFinal ("this morning.") against 60ms/380ms bridge clobber', () => {
    const sid = 'sess-v48-setup-hold';
    const emitter = new EventEmitter();
    const appliedDelays: number[] = [];
    const session: Parameters<typeof installPreemptiveSubsecondBridge>[0]['session'] =
      Object.assign(Object.create(null), {
        agentState: 'listening',
        updateOptions: (opts: { turnHandling: { endpointing: { minDelay: number } } }) => {
          appliedDelays.push(opts.turnHandling.endpointing.minDelay);
        },
      });
    const env = {
      SMART_TURN_VAD_EOT: 'on',
      SPECULATIVE_PREWARM_ACTUATOR: 'on',
      PREEMPTIVE_SUBSECOND_BRIDGE: 'on',
    };
    const input = {
      session,
      sessionWithEvents: emitter,
      sessionEventHandlers: [],
      sessionId: sid,
      userId: 'u-v48',
      cleanupFunctions: [],
    };
    const endpointActuator = {
      onSpeculativeTurnShift: vi.fn(() => null),
      onAcousticEot: vi.fn((ev: { recommendedWaitMs: number }) => {
        appliedDelays.push(ev.recommendedWaitMs);
        return ev.recommendedWaitMs;
      }),
      restoreBaseDelay: vi.fn(),
      currentMinDelayMs: () => 300,
    };
    attachSmartTurnVadEot(
      input,
      {
        flags: { rustAcousticEot: true },
        perception: { isAcousticEotActive: true, isUsingOnnxEot: true, resetTurn: vi.fn() },
        evaluateEndOfTurn: () => ({
          probability: 0.88,
          threshold: 0.58,
          endTurn: true,
          recommendedWaitMs: 60,
          source: 'onnx_acoustic_eot',
          reason: 'onnx_fused_acoustic_eot',
        }),
      },
      endpointActuator,
      env
    );
    const detach = installPreemptiveSubsecondBridge(
      input,
      () => ({ hasTrailingInhale: false, vapEndProb: 0.85 }),
      env
    );

    emitter.emit('user_input_transcribed', {
      transcript: 'Oh, and Biscuit chewed up my phone charger this morning.',
      isFinal: true,
    });
    // Smart-Turn sets 1200 ms hold; PreemptiveSubsecondBridge must NOT overwrite with 60 ms or 380 ms
    expect(appliedDelays).toEqual([1200]);

    detach?.();
    cleanupSessionFrontierRuntime(sid);
  });

  it('unlocks Turn 3 32-46 word stretch (p75) without short_punch contradiction + [laughter] on playful turns', () => {
    const env = { LIVING_SONIC_TEXTURE: 'on', HUMAN_MICRO_SPEECH_PROSODY: 'on' };
    const t3Heavy = buildHumanMicroSpeechDirective({
      sessionId: 'sess-v48-elastic',
      personaId: 'ferni',
      transcript: 'I do not even know where to start with all of this.',
      turnIndex: 3,
      env,
    });
    expect(t3Heavy?.cue).toContain('32-46');
    expect(t3Heavy?.cue).not.toContain('5-10 vivid spoken words');

    const t2Playful = buildHumanMicroSpeechDirective({
      sessionId: 'sess-v48-elastic',
      personaId: 'ferni',
      transcript: 'She knocked my water glass right onto my keyboard while staring at me.',
      turnIndex: 2,
      env,
    });
    expect(t2Playful?.allowLaughterTag).toBe(true);
    expect(t2Playful?.cue).toContain('[laughter]');
    cleanupSessionFrontierRuntime('sess-v48-elastic');
  });
});
