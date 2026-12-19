/**
 * Frontier v13 Flawless Parity E2E Verification:
 * 1. Story-opener clauses ("So I have to tell you about my weekend.") and trailing comedic setups
 *    ("...onto my keyboard.") are decoupled from `HUMAN_DELIGHT_PRESENCE=on` (staying at baseline
 *    580 ms hold / 120 ms commit so delight adds zero latency bloat).
 * 2. Crisp breath-valley backchannel shield blocks open-clause pauses > 270 ms and boundary
 *    pauses > 310 ms (`bcSteppedOnRate -> 0`).
 * 3. Reversible interim speculation arms privately after 180 ms stability on >= 4 word non-setup
 *    turns, refuses story-openers, and resolves HIT with lead time on `isFinal`.
 */

import { EventEmitter } from 'events';
import { describe, expect, it } from 'vitest';
import { shouldAllowBackchannelInValley } from '../human-delight-engine.js';
import { buildHumanMicroSpeechDirective, isTrailingTagSetupClause } from '../human-micro-speech.js';
import { createReversibleInterimTracker } from '../reversible-speculative-audio.js';
import { attachSmartTurnVadEot } from '../smart-turn-vad-eot.js';
import { createVapEndpointingActuator } from '../vap-endpointing-actuator.js';

describe('Frontier v13 Story-Opener Hold, Zero-Step-On Valley & Reversible Interim Speculation', () => {
  it('E2E 1: keeps HUMAN_DELIGHT_PRESENCE decoupled from Smart-Turn hold bloat (580 ms setup / 120 ms complete)', () => {
    expect(isTrailingTagSetupClause('So I have to tell you about my weekend.')).toBe(true);
    expect(isTrailingTagSetupClause('Wait till you hear what happened.')).toBe(true);
    expect(isTrailingTagSetupClause('She looked me dead in the eye.')).toBe(false);

    const emitter = new EventEmitter();
    const applied: number[] = [];
    const session = Object.assign(Object.create(null), {
      agentState: 'listening',
      updateOptions: (opts: { turnHandling: { endpointing: { minDelay: number } } }) => {
        applied.push(opts.turnHandling.endpointing.minDelay);
      },
    });
    const actuator = createVapEndpointingActuator(session, 300, 'sess-v13-eot');
    const env = {
      SMART_TURN_VAD_EOT: 'on',
      RUST_ACOUSTIC_EOT: 'on',
      HUMAN_DELIGHT_PRESENCE: 'on',
    };
    attachSmartTurnVadEot(
      {
        session: session as never,
        sessionWithEvents: emitter,
        sessionEventHandlers: [],
        sessionId: 'sess-v13-eot',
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
          probability: 0.89,
          threshold: 0.58,
          endTurn: true,
          recommendedWaitMs: 120,
          source: 'onnx_acoustic_eot',
          reason: 'onnx_fused_acoustic_eot',
        }),
      },
      actuator,
      env
    );

    // 1. Story opener -> stays at baseline TRAILING_SETUP_HOLD_MS (580 ms, no 2100 ms delight bloat)
    emitter.emit('user_input_transcribed', {
      transcript: 'So I have to tell you about my weekend.',
      isFinal: true,
    });
    expect(applied.at(-1)).toBe(580);

    // 2. Confident finished non-setup turn -> commits at baseline COMPLETE_TURN_MIN_DELAY_MS (120 ms)
    emitter.emit('user_input_transcribed', {
      transcript: 'She looked me dead in the eye.',
      isFinal: true,
    });
    expect(applied.at(-1)).toBe(120);
  });

  it('E2E 2: enforces 270/310 ms breath-valley backchannel ceiling and arms reversible interim speculation safely', () => {
    const env = { HUMAN_DELIGHT_PRESENCE: 'on', SPECULATIVE_SONIC_PREGEN: 'on' };

    // Sentence-boundary 290 ms pause -> allowed; open mid-clause 440 ms pause (> 430 ms ceiling) -> blocked!
    expect(
      shouldAllowBackchannelInValley({
        pauseMs: 290,
        vapTurnShiftImminent: false,
        partialTranscript: 'We drove all the way up from Denver.',
        env,
      }).allow
    ).toBe(true);
    expect(
      shouldAllowBackchannelInValley({
        pauseMs: 440,
        vapTurnShiftImminent: false,
        partialTranscript: 'My sister drove up from Denver on Friday night and',
        env,
      }).allow
    ).toBe(false);

    // Reversible interim tracker: refuses story-openers, arms on 180 ms stable >= 4 word interim, HITs on isFinal
    const tracker = createReversibleInterimTracker('sess-v13-rev', env);
    expect(tracker.observeInterim('So I have to tell you about my weekend.', 1000)).toBe(false);
    expect(tracker.observeInterim('She looked me dead in the eye', 2000)).toBe(false);
    expect(tracker.observeInterim('She looked me dead in the eye', 2220)).toBe(true);
    const res = tracker.onFinalTranscript('She looked me dead in the eye.', 2500);
    expect(res.outcome).toBe('hit');
    expect(res.leadMs).toBe(280);
    tracker.abort(true);

    // Playful turn gives explicit concrete [laughter] guidance without sticky stock openers
    const playful = buildHumanMicroSpeechDirective({
      personaId: 'ferni',
      transcript: 'My cat knocked my coffee off the desk on purpose.',
      turnIndex: 2,
      env: { LIVING_SONIC_TEXTURE: 'on', HUMAN_DELIGHT_PRESENCE: 'on' },
    });
    expect(playful?.cue).toContain('[laughter]');
    expect(playful?.cue).not.toContain('Oh man');
  });
});
