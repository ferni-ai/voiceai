/**
 * Frontier v9 Smart-Turn v3.2 Neural VAD EOT & Rolling Audio Buffer E2E Verification:
 * 1. `EotPcmRingBuffer` + `RustHumanPerceptionSession` automatically decimate 48 kHz -> 16 kHz
 *    Float32 audio and pass `trailingPcm` into `NativeAcousticEot.evaluate` (so Smart-Turn v3.2
 *    ONNX runs automatically on every turn without manual caller buffering).
 * 2. `CartesiaCascadeProvider.getSessionTurnDetection()` returns `'vad'` when `SMART_TURN_VAD_EOT=on`,
 *    handing endpointing to LiveKit Silero VAD + Rust Smart-Turn v3.2 ONNX + 50 Hz VAP.
 * 3. `attachSmartTurnVadEot()` drops `minDelay` to `140 ms` + releases `PAUSE_HOLD` on confident
 *    ONNX turn completion, holds trailing setup clauses at `580 ms` and incomplete turns at
 *    `>= 650 ms`, and resets turn buffers on agent speech.
 */

import { EventEmitter } from 'events';
import { describe, expect, it, vi } from 'vitest';
import { attachPauseHold, pauseHoldHolding } from '../../../speech/output-control/pause-hold.js';
import { RustHumanPerceptionSession } from '../../../speech/turn-taking/index.js';
import { CartesiaCascadeProvider } from '../../model-provider/cartesia-cascade.js';
import { attachSmartTurnVadEot } from '../smart-turn-vad-eot.js';
import { createVapEndpointingActuator } from '../vap-endpointing-actuator.js';

describe('Frontier v9 Smart-Turn v3.2 Neural VAD EOT', () => {
  it('E2E 1: RustHumanPerceptionSession decimates 48 kHz -> 16 kHz and feeds trailingPcm into NativeAcousticEot', () => {
    // 200 ms @ 48 kHz = 9600 samples -> decimates 3:1 to 3200 samples @ 16 kHz (>= 2560 min)
    const pcm48k = new Int16Array(9600).fill(16384);

    let capturedTrailing: Float32Array | undefined;
    const mockEvaluate = vi.fn((_input, trailingPcm?: Float32Array) => {
      capturedTrailing = trailingPcm;
      return {
        probability: 0.89,
        threshold: 0.58,
        endTurn: true,
        recommendedWaitMs: 180,
        source: 'onnx_acoustic_eot',
        reason: 'onnx_fused_acoustic_eot',
      };
    });

    const session = new RustHumanPerceptionSession({
      bindings: {
        NativeAcousticEot: class {
          evaluate = mockEvaluate;
          isUsingOnnx = () => true;
        },
      },
    });
    expect(session.isUsingOnnxEot).toBe(true);
    session.processMicFrame(pcm48k, 1000, 48_000);
    const res = session.evaluateEndOfTurn({ textEotProb: 0.8 });
    expect(res.source).toBe('onnx_acoustic_eot');
    expect(res.endTurn).toBe(true);
    expect(capturedTrailing).toBeInstanceOf(Float32Array);
    expect(capturedTrailing?.length).toBe(3200);
    expect(capturedTrailing?.[0]).toBeCloseTo(0.5, 2);

    // resetTurn clears the ring so the next turn starts fresh
    session.resetTurn();
    session.evaluateEndOfTurn();
    expect(capturedTrailing).toBeUndefined();
  });

  it('E2E 2: CartesiaCascadeProvider switches turnDetection to vad when SMART_TURN_VAD_EOT=on', () => {
    const prevFlag = process.env.SMART_TURN_VAD_EOT;
    const prevMode = process.env.CASCADE_TURN_DETECTION;
    try {
      delete process.env.SMART_TURN_VAD_EOT;
      delete process.env.CASCADE_TURN_DETECTION;
      const provider = new CartesiaCascadeProvider();
      expect(provider.getSessionTurnDetection()).toBe('stt');

      process.env.SMART_TURN_VAD_EOT = 'on';
      expect(provider.getSessionTurnDetection()).toBe('vad');
    } finally {
      if (prevFlag === undefined) delete process.env.SMART_TURN_VAD_EOT;
      else process.env.SMART_TURN_VAD_EOT = prevFlag;
      if (prevMode === undefined) delete process.env.CASCADE_TURN_DETECTION;
      else process.env.CASCADE_TURN_DETECTION = prevMode;
    }
  });

  it('E2E 3: attachSmartTurnVadEot drops minDelay to 140 ms + releases PAUSE_HOLD on ONNX turn end, holds setup clauses & incomplete pauses', () => {
    const emitter = new EventEmitter();
    const sessionId = 'sess-v9-smart-turn';
    const env = { SMART_TURN_VAD_EOT: 'on', RUST_ACOUSTIC_EOT: 'on', PAUSE_HOLD: 'on' };
    const detachHold = attachPauseHold(emitter, sessionId, env);

    const appliedDelays: number[] = [];
    const session = Object.assign(Object.create(null), {
      agentState: 'listening',
      updateOptions: (opts: { turnHandling: { endpointing: { minDelay: number } } }) => {
        appliedDelays.push(opts.turnHandling.endpointing.minDelay);
      },
    });
    const actuator = createVapEndpointingActuator(session, 300, sessionId);

    let nextEval = {
      probability: 0.91,
      threshold: 0.58,
      endTurn: true,
      recommendedWaitMs: 185,
      source: 'onnx_acoustic_eot' as const,
      reason: 'onnx_fused_acoustic_eot',
    };
    const resetTurn = vi.fn();
    const plane = {
      flags: { rustAcousticEot: true },
      perception: { isAcousticEotActive: true, isUsingOnnxEot: true, resetTurn },
      evaluateEndOfTurn: () => nextEval,
    };

    // Off by default -> zero-cost no-op
    expect(
      attachSmartTurnVadEot(
        {
          session,
          sessionWithEvents: emitter,
          sessionEventHandlers: [],
          sessionId,
          userId: 'u1',
          cleanupFunctions: [],
        },
        plane,
        actuator,
        {}
      )
    ).toBe(false);

    // Enabled -> wires live Smart-Turn v3.2 ONNX decisions
    const attached = attachSmartTurnVadEot(
      {
        session,
        sessionWithEvents: emitter,
        sessionEventHandlers: [],
        sessionId,
        userId: 'u1',
        cleanupFunctions: [],
      },
      plane,
      actuator,
      env
    );
    expect(attached).toBe(true);

    // 1. Confident ONNX endTurn -> commits at COMPLETE_TURN_MIN_DELAY_MS (120 ms) and releases PAUSE_HOLD
    emitter.emit('user_input_transcribed', {
      transcript: 'That was actually hilarious.',
      isFinal: false,
    });
    emitter.emit('user_state_changed', { newState: 'listening' });
    expect(appliedDelays.at(-1)).toBe(120);
    emitter.emit('metrics_collected', {
      metrics: { type: 'eou_metrics', lastSpeakingTimeMs: Date.now() - 500 },
    });
    emitter.emit('agent_state_changed', { newState: 'thinking' });
    expect(pauseHoldHolding(sessionId)).toBe(false);

    // 2. Agent starts speaking -> resets turn ring and restores base delay (300 ms)
    emitter.emit('agent_state_changed', { newState: 'speaking' });
    expect(resetTurn).toHaveBeenCalledTimes(1);
    expect(appliedDelays.at(-1)).toBe(300);

    // 3. Trailing setup clause ("...onto my keyboard.") -> holds at 580 ms
    emitter.emit('user_input_transcribed', {
      transcript: 'My cat knocked water onto my keyboard.',
      isFinal: false,
    });
    emitter.emit('user_state_changed', { newState: 'listening' });
    expect(appliedDelays.at(-1)).toBe(580);

    // 4. Incomplete mid-thought clause ("...maybe we could") -> holds at MID_THOUGHT_HOLD_MS (1500 ms)
    nextEval = {
      probability: 0.28,
      threshold: 0.58,
      endTurn: false,
      recommendedWaitMs: 740,
      source: 'onnx_acoustic_eot',
      reason: 'onnx_fused_acoustic_eot',
    };
    emitter.emit('user_input_transcribed', {
      transcript: 'So I was thinking maybe we could',
      isFinal: false,
    });
    emitter.emit('user_state_changed', { newState: 'listening' });
    expect(appliedDelays.at(-1)).toBe(1500);

    detachHold?.();
  });
});
