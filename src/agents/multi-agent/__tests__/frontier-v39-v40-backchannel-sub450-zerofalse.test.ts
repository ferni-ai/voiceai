/**
 * Frontier v39–v40 E2E Unit Tests:
 * - v39a: `SINGLE_BURST_CONFIRM_MS = 720` preserves 620 ms `"Uh-huh"` backchannel + tail (3/3
 *         backchannel survival) while still yielding on >= 720 ms sustained speech and 220 ms
 *         crisp consonant interrupts.
 * - v39b: `smart-turn-vad-eot` holds `1,200 ms` on trailing setup clauses (`"this morning."`)
 *         when `SPECULATIVE_PREWARM_ACTUATOR=on` (even with `HUMAN_DELIGHT_PRESENCE=off`),
 *         preventing audible false starts before `"So, that was fun."`.
 */

import { describe, expect, it, vi } from 'vitest';
import { createFastYieldAcousticTracker } from '../duplex-fast-yield.js';
import { attachSmartTurnVadEot } from '../smart-turn-vad-eot.js';

describe('Frontier v39–v40 — 3/3 Backchannel Survival, 220ms ZCR Barge-In & 0 False Starts', () => {
  it('v39a: survives 620ms single-burst "Uh-huh" + tail while cutting >=720ms sustained & 220ms consonant barge-in', () => {
    const tracker = createFastYieldAcousticTracker();
    const tuning = { bargeInMinSpeechMs: 260, route: 'unknown' };

    // Live t7 ("Uh-huh" 552 ms + 68 ms tail = 620 ms voiced, low ZCR) -> survives 100%
    for (let ms = 20; ms <= 620; ms += 20) {
      const v = tracker.observeSpeech(20, tuning, { rmsDb: -14, zcr: 0.022 });
      expect(v.shouldYield).toBe(false);
    }
    // Sustained 720 ms monologue still yields cleanly
    for (let ms = 640; ms <= 700; ms += 20) {
      expect(tracker.observeSpeech(20, tuning, { rmsDb: -14, zcr: 0.022 }).shouldYield).toBe(false);
    }
    const sustained = tracker.observeSpeech(20, tuning, { rmsDb: -14, zcr: 0.022 });
    expect(sustained.shouldYield).toBe(true);
    expect(sustained.reason).toBe('sustained');

    // Real consonant floor-take ("Wait, sorry...": 80 ms high-ZCR onset) still cuts at 220 ms
    tracker.reset();
    let yieldMs: number | null = null;
    for (let ms = 20; ms <= 300; ms += 20) {
      const zcr = ms <= 80 ? 0.25 : 0.016;
      const rmsDb = ms <= 80 ? -25 : -14;
      if (tracker.observeSpeech(20, tuning, { rmsDb, zcr }).shouldYield && yieldMs === null) {
        yieldMs = ms;
      }
    }
    expect(yieldMs).toBe(220);
  });

  it('v39b: holds 1200ms on trailing setup clause ("this morning.") under SPECULATIVE_PREWARM_ACTUATOR=on', () => {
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
        probability: 0.85,
        threshold: 0.58,
        endTurn: true,
        recommendedWaitMs: 60,
        source: 'onnx_acoustic_eot' as const,
        reason: 'onnx_fused_acoustic_eot',
      }),
    };
    const fakeSession = {} as unknown as Parameters<typeof attachSmartTurnVadEot>[0]['session'];
    const fakeEvents = {
      on: (event: string, handler: (ev: unknown) => void) => handlers.set(event, handler),
    } as unknown as Parameters<typeof attachSmartTurnVadEot>[0]['sessionWithEvents'];

    attachSmartTurnVadEot(
      {
        session: fakeSession,
        sessionId: 'sess-v39-trailing',
        sessionWithEvents: fakeEvents,
        sessionEventHandlers: [],
        cleanupFunctions: [],
        userId: undefined,
      },
      plane,
      endpointActuator,
      {
        SMART_TURN_VAD_EOT: 'on',
        SPECULATIVE_PREWARM_ACTUATOR: 'on',
        HUMAN_DELIGHT_PRESENCE: 'off',
      }
    );

    handlers.get('user_input_transcribed')?.({
      transcript: 'Oh, and Biscuit chewed up my phone charger this morning.',
      isFinal: true,
    });
    expect(appliedWaits).toEqual([1200]);
  });
});
