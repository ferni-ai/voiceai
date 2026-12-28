/**
 * Frontier v58:
 * 1. GateV0 active-echo coverage + gain-consistency check (`gate-v0.ts`): clean-call single-hump
 *    backchannel overlap never false-locks GateV0 (keeping MicBargeInActuator unblinded on talk-over).
 * 2. Opt-in 600 ms greeting-onset echo lock (`GateV0({ fastInitialLock: true })`): locks onto
 *    speakerphone echo in <= 700 ms inside the greeting before closing clauses can trigger phantoms.
 * 3. Sub-700 ms turn-gap latency: finalized punctuated complete sentences commit without 650+ ms
 *    upspeak holds in `smart-turn-vad-eot.ts`, punctuation-only updates in `first-turn-fast.ts` do
 *    not reset stability timers, and `earlyOpeningWaitMs` tightens to 60 ms under
 *    `PREEMPTIVE_SUBSECOND_BRIDGE=on`.
 */
import { EventEmitter } from 'node:events';
import { stt } from '@livekit/agents';
import { AudioFrame } from '@livekit/rtc-node';
import { describe, expect, it, vi } from 'vitest';
import { earlyOpeningWaitMs } from '../../integrations/turn-opening-sound.js';
import { FirstTurnGate, PUNCTUATED_SILENCE_MS } from '../../personas/first-turn-fast.js';
import { GateV0 } from '../self-voice-gate/gate-v0.js';
import { RefRing } from '../self-voice-gate/reference-tap.js';
import { attachSmartTurnVadEot } from '../smart-turn-vad-eot.js';

const RATE = 16_000;
const HOP = 160;
const T0 = 10_000;

function seededRng(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe('frontier v58: zero clean-call false echo locks, 600 ms greeting lock, and sub-700 ms turn gaps', () => {
  it('1. GateV0 never false-locks on clean-call single-hump backchannel overlap', () => {
    const ring = new RefRing();
    const gate = new GateV0(ring, undefined, { fastInitialLock: true });
    const rand = seededRng(42);
    // 3 s of Ferni talking continuously with modulated speech bursts
    const totalHops = 300;
    const refHops: Int16Array[] = [];
    for (let h = 0; h < totalHops; h++) {
      const amp = h % 35 < 24 ? 5000 + 3500 * Math.sin(h * 0.4) : 0;
      const d = new Int16Array(HOP).map(() => Math.round((rand() * 2 - 1) * amp));
      refHops.push(d);
      ring.write(new AudioFrame(d, RATE, 1, HOP), T0 + h * 10);
    }

    // Clean call mic: digital silence EXCEPT one 350 ms caller backchannel ("mm-hmm") at h=120..155
    // shaped identically to Ferni's burst 40 hops earlier (worst-case coincidental correlation!).
    let lockedEver = false;
    for (let h = 0; h < totalHops; h++) {
      const mic = new Int16Array(HOP);
      if (h >= 120 && h < 155) {
        const src = refHops[h - 40]!;
        for (let i = 0; i < HOP; i++) mic[i] = Math.round(src[i]! * 0.8);
      }
      gate.pushMic(mic, T0 + h * 10);
      if (gate.isConfidentLock()) lockedEver = true;
    }

    expect(lockedEver).toBe(false);
    expect(gate.window().lagMs).toBeNull();
    expect(gate.lastP()).toBe(1);
  });

  it('2. GateV0 fastInitialLock locks onto real -18 dB speakerphone echo by 700 ms inside greeting', () => {
    const ring = new RefRing();
    const gate = new GateV0(ring, undefined, { fastInitialLock: true });
    const rand = seededRng(17);
    const lagHops = 12; // 120 ms echo lag
    const echoGain = Math.pow(10, -18 / 20);
    const totalHops = 100; // 1.0 s greeting onset
    const refHops: Int16Array[] = [];
    for (let h = 0; h < totalHops; h++) {
      const amp = h % 23 < 17 ? 4500 + 3500 * Math.sin(h * 0.55) : 0;
      const d = new Int16Array(HOP).map(() => Math.round((rand() * 2 - 1) * amp));
      refHops.push(d);
      ring.write(new AudioFrame(d, RATE, 1, HOP), T0 + h * 10);
    }

    let firstLockHop = -1;
    for (let h = 0; h < totalHops; h++) {
      const mic = new Int16Array(HOP);
      if (h >= lagHops) {
        const src = refHops[h - lagHops]!;
        for (let i = 0; i < HOP; i++) {
          mic[i] = Math.round(src[i]! * echoGain + (rand() * 2 - 1) * 18);
        }
      }
      gate.pushMic(mic, T0 + h * 10);
      if (firstLockHop < 0 && gate.isConfidentLock()) firstLockHop = h;
    }

    expect(firstLockHop).toBeGreaterThanOrEqual(50);
    expect(firstLockHop).toBeLessThanOrEqual(75);
    expect(Math.abs((gate.window().lagMs ?? -999) - lagHops * 10)).toBeLessThanOrEqual(20);
    expect(gate.lastP()).toBeLessThan(0.25);
  });

  it('3. Smart-Turn commits finalized punctuated complete sentences on upspeak (0.42), while still holding setup clauses', () => {
    const emitter = new EventEmitter();
    const applied: Array<{ endTurn: boolean; waitMs: number }> = [];
    const endpointActuator = {
      onAcousticEot: vi.fn((ev: { endTurn: boolean; recommendedWaitMs: number }) => {
        applied.push({ endTurn: ev.endTurn, waitMs: ev.recommendedWaitMs });
        return ev.recommendedWaitMs;
      }),
      restoreBaseDelay: vi.fn(),
    };
    const plane = {
      flags: { rustAcousticEot: true },
      perception: { isAcousticEotActive: true, isUsingOnnxEot: true, resetTurn: vi.fn() },
      evaluateEndOfTurn: vi.fn(() => ({
        probability: 0.42, // playful/rising intonation below 0.58 acoustic threshold
        threshold: 0.58,
        endTurn: false,
        recommendedWaitMs: 900,
        source: 'onnx_acoustic_eot' as const,
        reason: 'onnx_fused_acoustic_eot',
      })),
    };

    attachSmartTurnVadEot(
      {
        session: emitter,
        sessionWithEvents: emitter,
        sessionId: 'sess-v58-eot',
        sessionEventHandlers: [],
        cleanupFunctions: [],
      } as never,
      plane,
      endpointActuator as never,
      { SMART_TURN_VAD_EOT: 'on', SPECULATIVE_PREWARM_ACTUATOR: 'on' }
    );

    // Finalized punctuated complete sentence -> MUST commit immediately (120 ms), NOT hold 900 ms!
    emitter.emit('user_input_transcribed', {
      transcript: 'I am pretty sure she looked me dead in the eye.',
      isFinal: true,
    });
    expect(applied.at(-1)).toEqual({ endTurn: true, waitMs: 120 });

    // Trailing-tag setup clause -> MUST STILL HOLD (1200 ms) for "Again."!
    emitter.emit('user_input_transcribed', {
      transcript: 'My cat just knocked a glass of water onto my keyboard.',
      isFinal: true,
    });
    expect(applied.at(-1)?.endTurn).toBe(false);
    expect(applied.at(-1)?.waitMs).toBeGreaterThanOrEqual(580);
  });

  it('4. FirstTurnGate does not reset stability timer on trailing period only, and earlyOpeningWaitMs tightens to 60 ms under PREEMPTIVE_SUBSECOND_BRIDGE', () => {
    let clock = 1000;
    const gate = new FirstTurnGate(() => clock);
    const voiced = new Int16Array(320).fill(3000);
    const silent = new Int16Array(320).fill(0);

    gate.onEvent({ type: stt.SpeechEventType.START_OF_SPEECH });
    clock += 20;
    gate.onFrame(silent, 20); // establish quiet floor before caller speaks
    for (let i = 0; i < 50; i++) {
      clock += 20;
      gate.onFrame(voiced, 20);
    }
    // Unpunctuated words land, then 300 ms of silence passes
    gate.onEvent({
      type: stt.SpeechEventType.INTERIM_TRANSCRIPT,
      alternatives: [
        {
          text: 'Hey Ferni it has been kind of a long day',
          language: 'en' as never,
          startTime: 0,
          endTime: 1,
          confidence: 0.9,
        },
      ],
    });
    for (let i = 0; i < 19; i++) {
      clock += 20;
      gate.onFrame(silent, 20);
    }
    // Ink appends ONLY the trailing period '.' after 380 ms of silence -> MUST NOT reset changedAt!
    gate.onEvent({
      type: stt.SpeechEventType.INTERIM_TRANSCRIPT,
      alternatives: [
        {
          text: 'Hey Ferni it has been kind of a long day.',
          language: 'en' as never,
          startTime: 0,
          endTime: 1,
          confidence: 0.9,
        },
      ],
    });
    clock += 20;
    const emitted = gate.onFrame(silent, 20);
    expect(gate.voice.silenceMs).toBeGreaterThanOrEqual(PUNCTUATED_SILENCE_MS);
    expect(
      emitted.some((e) => typeof e !== 'string' && e.type === stt.SpeechEventType.END_OF_SPEECH)
    ).toBe(true);

    // earlyOpeningWaitMs stays 120 ms by default, tightens to 60 ms under PREEMPTIVE_SUBSECOND_BRIDGE=on
    expect(earlyOpeningWaitMs({ TURN_OPENING_SOUND: 'early' })).toBe(120);
    expect(
      earlyOpeningWaitMs({ TURN_OPENING_SOUND: 'early', PREEMPTIVE_SUBSECOND_BRIDGE: 'on' })
    ).toBe(60);
    expect(
      earlyOpeningWaitMs({
        TURN_OPENING_SOUND: 'early',
        PREEMPTIVE_SUBSECOND_BRIDGE: 'on',
        TURN_OPENING_EARLY_MS: '90',
      })
    ).toBe(90);
  });
});
