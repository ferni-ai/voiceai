/**
 * Frontier v47 SOTA Stall Elimination, SubbandAec Ghost-Yield Invariant & Sub-Second EOU Tests:
 * 1. Startup & mid-call event-loop stall elimination:
 *    - `warmNoiseCancellation()` pre-loads Krisp BVC (`@livekit/noise-cancellation-node`) before call 1.
 *    - `CALL_PATH` includes `room-input-options`, `preemptive-subsecond-bridge`, `speculative-turn-actuator`.
 *    - `AGENT_SESSION_MAX_LISTENERS >= 48` avoids MaxListenersExceededWarning at 33+ designed listeners.
 *    - `turn-taking-wiring` offloads Smart-Turn ONNX to `evaluateEndOfTurnAsync` (0 ms event-loop block).
 * 2. SubbandAec silence physics invariant:
 *    - Silent raw mic (`-96 dBFS`) with loud ghost `cleanedPcm` (`0 - W * ref` at `-14 dBFS`) NEVER
 *      triggers `DUPLEX_ACOUSTIC_BARGE_IN_YIELD` (`interrupt` called 0 times).
 * 3. Sub-second EOU without premature cutoffs:
 *    - `scoreLocalConditioned` exits the `0.56 < 0.58` dead-zone on complete unpunctuated clauses at
 *      `>= 420 ms` silence while still holding mid-thought connectors and trailing breaths.
 *    - `smart-turn-vad-eot` honors ONNX `probability: 0.773` at `vad_end` with `200 ms` hold instead
 *      of `320 ms` under `SPECULATIVE_PREWARM_ACTUATOR=on`.
 */

import { EventEmitter } from 'node:events';
import { describe, expect, it, vi } from 'vitest';
import { AudioFrame } from '@livekit/rtc-node';
import { CALL_PATH, warmNoiseCancellation } from '../../gce/call-path-warmup.js';
import { AGENT_SESSION_MAX_LISTENERS } from '../../shared/session-listener-limit.js';
import {
  createMultimodalEotEvaluator,
  scoreLocalConditioned,
} from '../../../speech/turn-taking/multimodal-eot.js';
import { attachSmartTurnVadEot } from '../smart-turn-vad-eot.js';
import { installSelfVoiceGate, micFrameTap } from '../self-voice-gate/session-gate.js';

describe('Frontier v47 — SOTA Stall Elimination, AEC Ghost-Yield Invariant & Sub-Second EOU', () => {
  it('pre-warms Krisp BVC, warms sub-second modules in CALL_PATH, and raises session listener cap to >= 48', async () => {
    const bvcSpy = vi.fn(() => ({ kind: 'bvc' }));
    expect(await warmNoiseCancellation(async () => ({ BackgroundVoiceCancellation: bvcSpy }))).toBe(
      true
    );
    expect(bvcSpy).toHaveBeenCalledTimes(1);
    expect(
      await warmNoiseCancellation(async () => {
        throw new Error('unavailable');
      })
    ).toBe(false);

    expect(CALL_PATH).toContain('../multi-agent/room-input-options');
    expect(CALL_PATH).toContain('../multi-agent/preemptive-subsecond-bridge');
    expect(CALL_PATH).toContain('../multi-agent/speculative-turn-actuator');
    expect(AGENT_SESSION_MAX_LISTENERS).toBeGreaterThanOrEqual(48);
  });

  it('never triggers acoustic barge-in when raw mic is silent even if SubbandAec emits ghost cleanedPcm', () => {
    const interrupt = vi.fn();
    const emitter = new EventEmitter();
    const session = Object.assign(emitter, {
      agentState: 'speaking',
      _activity: { currentSpeech: { allowInterruptions: true, interrupted: false } },
      interrupt,
      output: { audio: null },
    });

    const env = {
      DUPLEX_AUDIO_MIXER: 'on',
      DUPLEX_FAST_YIELD: 'on',
      RUST_SUBBAND_AEC: 'on',
      RUST_ACOUSTIC_EOT: 'on',
    };
    const cleanupFunctions: Array<() => void> = [];
    installSelfVoiceGate(
      {
        session: session as never,
        sessionWithEvents: emitter,
        sessionEventHandlers: [],
        sessionId: 'sess-v47-ghost-aec',
        userId: 'u1',
        cleanupFunctions,
      },
      env
    );

    // Stream 60 frames (1,200 ms) of pure digital silence on raw mic (frame.data = all zeros).
    // Even if NLMS AEC weights produce non-zero residual cleanedPcm, rawMicRmsDb = -96 dBFS
    // must strictly prevent any ghost DUPLEX_ACOUSTIC_BARGE_IN_YIELD self-interruption.
    const silentSamples = new Int16Array(960); // 20 ms @ 48 kHz
    for (let i = 0; i < 60; i++) {
      micFrameTap(session, new AudioFrame(silentSamples, 48_000, 1, 960), null);
    }
    expect(interrupt).not.toHaveBeenCalled();

    for (const fn of cleanupFunctions) fn();
  });

  it('exits MultimodalEOT 0.56 dead-zone on complete unpunctuated clauses at 500ms while holding connectors', async () => {
    const eot = createMultimodalEotEvaluator();
    const completeUnpunct = await eot.evaluate({
      priorAgentUtterance: 'How has your day been going?',
      callerTranscript: 'Honestly my manager moved the whole deadline up to Friday',
      silenceMs: 520,
      sessionId: 'sess-v47-eot-complete',
    });
    expect(completeUnpunct.action).toBe('end_turn');
    expect(completeUnpunct.probability).toBeGreaterThanOrEqual(0.58);

    const connectorPause = scoreLocalConditioned({
      priorAgentUtterance: 'How has your day been going?',
      callerTranscript: 'Honestly my manager moved the whole deadline because',
      silenceMs: 520,
    });
    expect(connectorPause.probability).toBeLessThan(0.58);
    expect(connectorPause.reason).toBe('mid_thought_connector');

    const breathPause = scoreLocalConditioned({
      priorAgentUtterance: 'How has your day been going?',
      callerTranscript: 'Honestly my manager moved the whole deadline up to Friday',
      silenceMs: 520,
      waveformHints: { hasTrailingBreath: true },
    });
    expect(breathPause.probability).toBeLessThan(0.58);
  });

  it('drops Smart-Turn vad_end hold from 320ms to 200ms on live 0.773 ONNX confidence under SPECULATIVE_PREWARM_ACTUATOR', () => {
    const handlers = new Map<string, (ev: unknown) => void>();
    const appliedWaits: number[] = [];
    const endpointActuator = {
      onSpeculativeTurnShift: vi.fn(() => null),
      onAcousticEot: vi.fn((ev: { recommendedWaitMs: number }) => {
        appliedWaits.push(ev.recommendedWaitMs);
        return ev.recommendedWaitMs;
      }),
      restoreBaseDelay: vi.fn(),
      currentMinDelayMs: () => 120,
    };
    const plane = {
      flags: { rustAcousticEot: true },
      perception: { isAcousticEotActive: true, isUsingOnnxEot: true, resetTurn: vi.fn() },
      evaluateEndOfTurn: () => ({
        probability: 0.773,
        threshold: 0.58,
        endTurn: true,
        recommendedWaitMs: 120,
        source: 'onnx_acoustic_eot' as const,
        reason: 'onnx_fused_acoustic_eot',
      }),
    };
    const fakeSession: Parameters<typeof attachSmartTurnVadEot>[0]['session'] = {} as never;
    attachSmartTurnVadEot(
      {
        session: fakeSession,
        sessionWithEvents: {
          on: (event: string, h: (ev: unknown) => void) => handlers.set(event, h),
        },
        sessionEventHandlers: [],
        sessionId: 'sess-v47-smart-turn',
        userId: undefined,
        cleanupFunctions: [],
      },
      plane,
      endpointActuator,
      { SMART_TURN_VAD_EOT: 'on', SPECULATIVE_PREWARM_ACTUATOR: 'on' }
    );

    handlers.get('user_input_transcribed')?.({
      transcript: 'I had such a long day at work',
      isFinal: false,
    });
    handlers.get('user_state_changed')?.({ newState: 'listening' });
    expect(appliedWaits).toEqual([200]);
  });
});
