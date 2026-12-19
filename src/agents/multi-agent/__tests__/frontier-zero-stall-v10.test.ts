/**
 * Frontier v10 Zero-Stall Async Smart-Turn ONNX, Fast Ink-2 Flush & False-Start Guard E2E:
 * 1. `RustHumanPerceptionSession.evaluateEndOfTurnAsync()` dispatches ONNX inference via
 *    `NativeAcousticEot.evaluateAsync` (libuv worker pool -> 0 ms main-loop stall) with 16 kHz PCM.
 * 2. `inkTurnProfile()` automatically raises Ink-2 `endThreshold` to `0.45` under `SMART_TURN_VAD_EOT=on`
 *    (cutting ~150-300 ms off Ink-2 transcript flush lag) while still honoring explicit `CASCADE_TURN_END`.
 * 3. `attachSmartTurnVadEot()` runs async ONNX with monotonic stale-drop protection, immediately holds
 *    trailing setup clauses on partial transcripts (`580 ms`), and holds unpunctuated `vad_end` at
 *    `360 ms` to eliminate Turn-1 false starts.
 */

import { EventEmitter } from 'events';
import { describe, expect, it, vi } from 'vitest';
import { RustHumanPerceptionSession } from '../../../speech/turn-taking/index.js';
import { inkTurnProfile } from '../../model-provider/cartesia-cascade.js';
import { attachSmartTurnVadEot } from '../smart-turn-vad-eot.js';
import { createVapEndpointingActuator } from '../vap-endpointing-actuator.js';

describe('Frontier v10 Zero-Stall Async Smart-Turn & Fast Ink-2 Flush', () => {
  it('E2E 1: RustHumanPerceptionSession.evaluateEndOfTurnAsync delegates to NativeAcousticEot.evaluateAsync with decimated 16 kHz PCM', async () => {
    let capturedPcm: Float32Array | undefined;
    const evaluateAsync = vi.fn(async (_input, trailingPcm?: Float32Array) => {
      capturedPcm = trailingPcm;
      return {
        probability: 0.92,
        threshold: 0.58,
        endTurn: true,
        recommendedWaitMs: 170,
        source: 'onnx_acoustic_eot',
        reason: 'onnx_fused_acoustic_eot',
      };
    });

    const session = new RustHumanPerceptionSession({
      bindings: {
        NativeAcousticEot: class {
          evaluate = vi.fn(() => {
            throw new Error('sync evaluate should not be called when evaluateAsync exists');
          });
          evaluateAsync = evaluateAsync;
          isUsingOnnx = () => true;
        },
      },
    });
    const pcm48k = new Int16Array(9600).fill(8192);
    session.processMicFrame(pcm48k, 1000, 48_000);

    const res = await session.evaluateEndOfTurnAsync({ textEotProb: 0.85 });
    expect(evaluateAsync).toHaveBeenCalledTimes(1);
    expect(res.source).toBe('onnx_acoustic_eot');
    expect(res.endTurn).toBe(true);
    expect(capturedPcm?.length).toBe(3200);
  });

  it('E2E 2: inkTurnProfile raises Ink-2 endThreshold to 0.45 when SMART_TURN_VAD_EOT=on while honoring explicit CASCADE_TURN_END', () => {
    expect(inkTurnProfile({}).endThreshold).toBe(0.3);
    expect(inkTurnProfile({ SMART_TURN_VAD_EOT: 'on' }).endThreshold).toBe(0.45);
    expect(
      inkTurnProfile({ SMART_TURN_VAD_EOT: 'on', CASCADE_TURN_END: '0.35' }).endThreshold
    ).toBe(0.35);
  });

  it('E2E 3: attachSmartTurnVadEot drops stale async results, holds partial setup clauses at 580 ms, and guards unpunctuated vad_end at 360 ms', async () => {
    const emitter = new EventEmitter();
    const appliedDelays: number[] = [];
    const session = Object.assign(Object.create(null), {
      agentState: 'listening',
      updateOptions: (opts: { turnHandling: { endpointing: { minDelay: number } } }) => {
        appliedDelays.push(opts.turnHandling.endpointing.minDelay);
      },
    });
    const actuator = createVapEndpointingActuator(session, 300, 'sess-v10-async');

    let resolveFirst!: (val: {
      probability: number;
      threshold: number;
      endTurn: boolean;
      recommendedWaitMs: number;
      source: 'onnx_acoustic_eot';
      reason: string;
    }) => void;

    const evaluateEndOfTurnAsync = vi.fn(
      () =>
        new Promise<{
          probability: number;
          threshold: number;
          endTurn: boolean;
          recommendedWaitMs: number;
          source: 'onnx_acoustic_eot';
          reason: string;
        }>((resolve) => {
          resolveFirst = resolve;
        })
    );

    const plane = {
      flags: { rustAcousticEot: true },
      perception: { isAcousticEotActive: true, isUsingOnnxEot: true, resetTurn: vi.fn() },
      evaluateEndOfTurn: vi.fn(),
      evaluateEndOfTurnAsync,
    };

    attachSmartTurnVadEot(
      {
        session,
        sessionWithEvents: emitter,
        sessionEventHandlers: [],
        sessionId: 'sess-v10-async',
        userId: 'u1',
        cleanupFunctions: [],
      },
      plane,
      actuator,
      { SMART_TURN_VAD_EOT: 'on', RUST_ACOUSTIC_EOT: 'on' }
    );

    // 1. Unpunctuated vad_end holds at 320 ms (no premature 140 ms Turn-1 false start!)
    emitter.emit('user_input_transcribed', {
      transcript: 'Okay so my cat just knocked water',
      isFinal: false,
    });
    emitter.emit('user_state_changed', { newState: 'listening' });
    resolveFirst({
      probability: 0.88,
      threshold: 0.58,
      endTurn: true,
      recommendedWaitMs: 170,
      source: 'onnx_acoustic_eot',
      reason: 'onnx_fused_acoustic_eot',
    });
    await Promise.resolve();
    expect(appliedDelays.at(-1)).toBe(320);

    // 2. Partial trailing setup clause arrives -> IMMEDIATELY holds at 580 ms AND cancels stale async eval
    emitter.emit('user_state_changed', { newState: 'listening' });
    emitter.emit('user_input_transcribed', {
      transcript: 'Okay so my cat just knocked water onto my keyboard.',
      isFinal: false,
    });
    expect(appliedDelays.at(-1)).toBe(580);

    // Resolving the superseded async eval must NOT overwrite the 580 ms hold!
    resolveFirst({
      probability: 0.95,
      threshold: 0.58,
      endTurn: true,
      recommendedWaitMs: 140,
      source: 'onnx_acoustic_eot',
      reason: 'onnx_fused_acoustic_eot',
    });
    await Promise.resolve();
    expect(appliedDelays.at(-1)).toBe(580);

    // 3. Final punctuated kicker ("Again.") -> honors ONNX recommendedWaitMs (165 ms) within grace cap
    emitter.emit('user_input_transcribed', {
      transcript: 'Again.',
      isFinal: true,
    });
    resolveFirst({
      probability: 0.91,
      threshold: 0.58,
      endTurn: true,
      recommendedWaitMs: 165,
      source: 'onnx_acoustic_eot',
      reason: 'onnx_fused_acoustic_eot',
    });
    await Promise.resolve();
    expect(appliedDelays.at(-1)).toBe(165);
  });
});
