/**
 * Frontier v14 Beat-the-Frontier E2E Verification:
 * 1. Story openers ("So I have to tell you about my weekend.") hold at 2100 ms (clearing natural
 *    1.8 s dramatic pauses for 0 false starts), while trailing comedic setups ("...onto my keyboard.")
 *    hold at 1200 ms and finished non-setup turns still commit at 100 ms.
 * 2. Multi-speaker 4-slot AOSC overlap bridge formats natural cocktail-party overlap cues when
 *    two speakers talk/laugh simultaneously on a shared mic.
 * 3. Elastic playful Turn 2+ guidance prevents 7-word stubs so playful calls hit vsHuman bands.
 */

import { EventEmitter } from 'events';
import { describe, expect, it } from 'vitest';
import { buildHumanMicroSpeechDirective, isStoryOpenerClause } from '../human-micro-speech.js';
import { tryCreateNativeMultiSpeakerTracker } from '../multi-speaker-overlap-bridge.js';
import { attachSmartTurnVadEot } from '../smart-turn-vad-eot.js';
import { createVapEndpointingActuator } from '../vap-endpointing-actuator.js';

describe('Frontier v14 Story-Opener 2100 ms Hold, 4-Speaker Overlap Bridge & Playful Rhythm', () => {
  it('E2E 1: distinguishes 2100 ms story openers, 1200 ms comedic setups, and 100 ms confident commits', () => {
    expect(isStoryOpenerClause('So I have to tell you about my weekend.')).toBe(true);
    expect(isStoryOpenerClause('My cat knocked water onto my keyboard.')).toBe(false);

    const emitter = new EventEmitter();
    const applied: number[] = [];
    const session = Object.assign(Object.create(null), {
      agentState: 'listening',
      updateOptions: (opts: { turnHandling: { endpointing: { minDelay: number } } }) => {
        applied.push(opts.turnHandling.endpointing.minDelay);
      },
    });
    const actuator = createVapEndpointingActuator(session, 300, 'sess-v14-hold');
    attachSmartTurnVadEot(
      {
        session: session as never,
        sessionWithEvents: emitter,
        sessionEventHandlers: [],
        sessionId: 'sess-v14-hold',
        userId: 'u1',
        cleanupFunctions: [],
      },
      {
        flags: { rustAcousticEot: true },
        perception: {
          isAcousticEotActive: true,
          isUsingOnnxEot: true,
          resetTurn: () => undefined,
        },
        evaluateEndOfTurn: () => ({
          probability: 0.9,
          threshold: 0.58,
          endTurn: true,
          recommendedWaitMs: 120,
          source: 'onnx_acoustic_eot',
          reason: 'onnx_fused_acoustic_eot',
        }),
      },
      actuator,
      { SMART_TURN_VAD_EOT: 'on', RUST_ACOUSTIC_EOT: 'on', HUMAN_DELIGHT_PRESENCE: 'on' }
    );

    emitter.emit('user_input_transcribed', {
      transcript: 'So I have to tell you about my weekend.',
      isFinal: true,
    });
    expect(applied.at(-1)).toBe(2100);

    emitter.emit('user_input_transcribed', {
      transcript: 'My cat knocked water onto my keyboard.',
      isFinal: true,
    });
    expect(applied.at(-1)).toBe(1200);

    emitter.emit('user_input_transcribed', {
      transcript: 'She looked me dead in the eye.',
      isFinal: true,
    });
    expect(applied.at(-1)).toBe(120);
  });

  it('E2E 2: 4-speaker AOSC overlap bridge emits warm multi-speaker cues and playful Turn 2+ enforces elastic rhythm', () => {
    let calls = 0;
    const tracker = tryCreateNativeMultiSpeakerTracker({
      enrollNamed: () => true,
      reset: () => undefined,
      processWindow: () => {
        calls += 1;
        if (calls === 1) {
          return {
            activeSpeaker: 'Seth',
            secondarySpeaker: 'Mom',
            overlapDetected: true,
            confidence: 0.84,
            speakerCount: 2,
          };
        }
        return {
          activeSpeaker: 'Mom',
          secondarySpeaker: null,
          overlapDetected: false,
          confidence: 0.91,
          speakerCount: 2,
        };
      },
    });

    expect(tracker?.enrollSpeaker('Seth', new Float32Array(1600))).toBe(true);
    const overlap = tracker?.observeAudioWindow(new Float32Array(1600));
    expect(overlap?.frame.overlapDetected).toBe(true);
    expect(overlap?.roomCue).toContain('Seth and Mom spoke together');

    const solo = tracker?.observeAudioWindow(new Float32Array(1600));
    expect(solo?.roomCue).toContain('Mom');
    tracker?.reset();

    const playfulT2 = buildHumanMicroSpeechDirective({
      personaId: 'ferni',
      transcript: 'She looked me dead in the eye while she did it.',
      turnIndex: 2,
      env: { LIVING_SONIC_TEXTURE: 'on', HUMAN_DELIGHT_PRESENCE: 'on' },
    });
    expect(playfulT2?.cue).toContain('do NOT stop at a 7-word quip');
  });
});
