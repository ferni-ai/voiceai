/**
 * Frontier v59:
 * 1. GateV0 AGC-boosted speakerphone echo lock (`gate-v0.ts`): locks onto +5 dB BVC/Pre-STT
 *    AGC-boosted speakerphone echo (tight corr >= 0.78 & coverage >= 0.80) and suppresses it,
 *    while STILL rejecting clean-call overlapping speech (0 false locks).
 * 2. Faster real-interrupt yield (`duplex-fast-yield.ts`): `drainOutputQueueBeforeClear(..., dropCut=true)`
 *    drains downstream `audioSource.clearQueue()` even when `DIRECT_RUST_WEBRTC_OUTPUT` is off,
 *    and multi-burst acoustic tracker yields at 300 ms voiced / 20 ms burst-2 while preserving
 *    single-burst backchannels (<= 550 ms).
 * 3. Zero 1,000 ms post-VAD punctuated EOU stalls & Turn-4 false-start elimination
 *    (`smart-turn-vad-eot.ts`): punctuated non-setup interims arriving after `vad_end` commit
 *    immediately without waiting for `isFinal`, while trailing-tag setup clauses hold for 1450 ms.
 */
import { EventEmitter } from 'node:events';
import { AudioFrame } from '@livekit/rtc-node';
import { describe, expect, it, vi } from 'vitest';
import {
  createFastYieldAcousticTracker,
  drainOutputQueueBeforeClear,
} from '../duplex-fast-yield.js';
import { GateV0 } from '../self-voice-gate/gate-v0.js';
import { RefRing } from '../self-voice-gate/reference-tap.js';
import {
  getSessionHumanAudioPlane,
  installSelfVoiceGate,
  micFrameTap,
} from '../self-voice-gate/session-gate.js';
import { isEchoSuppressedNow } from '../../shared/echo-suppression-state.js';
import { attachSmartTurnVadEot } from '../smart-turn-vad-eot.js';

const RATE = 16_000;
const HOP = 160;
const T0 = 20_000;

function seededRng(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe('frontier v59: AGC-boosted echo lock, direct dropCut queue drain, and post-VAD punctuated EOU', () => {
  it('1. GateV0 locks onto +5 dB AGC-boosted speakerphone echo and suppresses it while rejecting clean-call overlap', () => {
    // (a) Real speakerphone echo boosted to +5 dB over reference by client/BVC AGC
    const ring = new RefRing();
    const gate = new GateV0(ring, undefined, { fastInitialLock: true });
    const rand = seededRng(101);
    const lagHops = 14; // 140 ms echo lag
    const agcEchoGain = Math.pow(10, 5 / 20); // +5 dB AGC boost over reference
    const totalHops = 140;
    const refHops: Int16Array[] = [];
    for (let h = 0; h < totalHops; h++) {
      const amp = h % 25 < 18 ? 3200 + 2200 * Math.sin(h * 0.5) : 0;
      const d = new Int16Array(HOP).map(() => Math.round((rand() * 2 - 1) * amp));
      refHops.push(d);
      ring.write(new AudioFrame(d, RATE, 1, HOP), T0 + h * 10);
    }

    for (let h = 0; h < totalHops; h++) {
      const mic = new Int16Array(HOP);
      if (h >= lagHops) {
        const src = refHops[h - lagHops];
        if (src) {
          for (let i = 0; i < HOP; i++) {
            const v = Math.round((src[i] ?? 0) * agcEchoGain + (rand() * 2 - 1) * 14);
            mic[i] = Math.max(-32768, Math.min(32767, v));
          }
        }
      }
      gate.pushMic(mic, T0 + h * 10);
    }

    expect(gate.isConfidentLock()).toBe(true);
    expect(Math.abs((gate.window().lagMs ?? -999) - lagHops * 10)).toBeLessThanOrEqual(20);
    expect(gate.lastP()).toBeLessThan(0.25);

    // (b) Clean call: caller talks at ~0 dB relative to Ferni with partial/coincidental overlap
    const cleanRing = new RefRing();
    const cleanGate = new GateV0(cleanRing, undefined, { fastInitialLock: true });
    const rand2 = seededRng(202);
    let cleanLocked = false;
    for (let h = 0; h < 220; h++) {
      const refAmp = h % 30 < 20 ? 5000 + 2500 * Math.sin(h * 0.37) : 0;
      const refD = new Int16Array(HOP).map(() => Math.round((rand2() * 2 - 1) * refAmp));
      cleanRing.write(new AudioFrame(refD, RATE, 1, HOP), T0 + h * 10);

      // Caller speaks independently at full mic loudness (0 dB relative to ref)
      const micAmp = h >= 80 && h < 170 && h % 21 < 14 ? 5200 + 2400 * Math.cos(h * 0.61) : 0;
      const micD = new Int16Array(HOP).map(() => Math.round((rand2() * 2 - 1) * micAmp));
      cleanGate.pushMic(micD, T0 + h * 10);
      if (cleanGate.isConfidentLock()) cleanLocked = true;
    }

    expect(cleanLocked).toBe(false);
    expect(cleanGate.window().lagMs).toBeNull();
  });

  it('2. drainOutputQueueBeforeClear flushes downstream audioSource on dropCut even with DIRECT_RUST_WEBRTC_OUTPUT=off, and multi-burst yields at 300 ms / 20 ms', () => {
    const pauseNow = vi.fn();
    const dropCutReply = vi.fn();
    const clearQueue = vi.fn();
    const chain = {
      pauseNow,
      dropCutReply,
      nextInChain: {
        audioSource: {
          queuedDuration: 0.42,
          clearQueue,
        },
      },
    };

    const mode = drainOutputQueueBeforeClear(
      chain as never,
      { DUPLEX_FAST_YIELD: 'on', DIRECT_RUST_WEBRTC_OUTPUT: 'off' },
      true
    );
    expect(mode).toBe('resume_buffer_pause');
    expect(pauseNow).toHaveBeenCalledTimes(1);
    expect(dropCutReply).toHaveBeenCalledTimes(1);
    expect(clearQueue).toHaveBeenCalledTimes(1);

    // Multi-burst yields at 280 ms burst 1 + 140 ms pause + 20 ms burst 2 (total 300 ms voiced)
    const tracker = createFastYieldAcousticTracker();
    const tuning = { bargeInMinSpeechMs: 420, route: 'headset' };
    for (let i = 0; i < 14; i++) {
      const v = tracker.observeSpeech(20, tuning, { rmsDb: -22, zcr: 0.06 });
      expect(v.shouldYield).toBe(false);
    }
    for (let i = 0; i < 7; i++) tracker.observeQuiet(20);
    const hit = tracker.observeSpeech(20, tuning, { rmsDb: -22, zcr: 0.06 });
    expect(hit.shouldYield).toBe(true);
    expect(hit.reason).toBe('multi_burst');
    expect(hit.totalVoicedMs).toBe(300);

    // Single-burst backchannel (540 ms, low ZCR) still survives untouched
    tracker.reset();
    let bcYielded = false;
    for (let i = 0; i < 27; i++) {
      if (tracker.observeSpeech(20, tuning, { rmsDb: -24, zcr: 0.05 }).shouldYield) {
        bcYielded = true;
      }
    }
    expect(bcYielded).toBe(false);
  });

  it('3. Smart-Turn commits punctuated interims immediately after vad_end without waiting for isFinal, and holds trailing-tag setups for 1450 ms', () => {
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
        probability: 0.44,
        threshold: 0.58,
        endTurn: false,
        recommendedWaitMs: 960,
        source: 'onnx_acoustic_eot' as const,
        reason: 'onnx_fused_acoustic_eot',
      })),
    };

    attachSmartTurnVadEot(
      {
        session: emitter,
        sessionWithEvents: emitter,
        sessionId: 'sess-v59-eot',
        sessionEventHandlers: [],
        cleanupFunctions: [],
      } as never,
      plane,
      endpointActuator as never,
      { SMART_TURN_VAD_EOT: 'on', SPECULATIVE_PREWARM_ACTUATOR: 'on' }
    );

    // User finishes speaking (vad_end) while transcript is still unpunctuated interim
    emitter.emit('user_state_changed', { newState: 'speaking' });
    emitter.emit('user_input_transcribed', {
      transcript: "I'm pretty sure she looked me dead in the eye while she did it",
      isFinal: false,
    });
    emitter.emit('user_state_changed', { newState: 'listening' });
    expect(applied.at(-1)?.endTurn).toBe(false);

    // 40 ms later, Ink adds the period '.' on an interim (isFinal=false) -> MUST commit immediately!
    emitter.emit('user_input_transcribed', {
      transcript: "I'm pretty sure she looked me dead in the eye while she did it.",
      isFinal: false,
    });
    expect(applied.at(-1)).toEqual({ endTurn: true, waitMs: 120 });

    // Turn-4 setup clause ("this morning.") -> MUST hold for 1450 ms (prevents false start before "So I'm at like four percent.")
    emitter.emit('agent_state_changed', { newState: 'speaking' });
    emitter.emit('user_state_changed', { newState: 'speaking' });
    emitter.emit('user_state_changed', { newState: 'listening' });
    emitter.emit('user_input_transcribed', {
      transcript: 'Oh, and Biscuit chewed up my phone charger this morning.',
      isFinal: false,
    });
    expect(applied.at(-1)).toEqual({ endTurn: false, waitMs: 1450 });
  });

  it('4. micFrameTap suppresses confident GateV0 echo even when Rust NLMS emits false isDoubleTalk on Opus-scrambled audio, while passing real double-talk', async () => {
    vi.useFakeTimers({ toFake: ['performance'] });
    try {
      const emitter = new EventEmitter();
      let queued = 0;
      const roomSource = {
        get queuedDuration(): number {
          return queued;
        },
        captureFrame: vi.fn(async (f: AudioFrame) => {
          queued += f.samplesPerChannel / f.sampleRate;
        }),
        clearQueue: vi.fn(() => {
          queued = 0;
        }),
      };
      const session = {
        agentState: 'speaking',
        output: { audio: { nextInChain: { audioSource: roomSource } } },
      };
      installSelfVoiceGate(
        {
          session: session as never,
          sessionWithEvents: emitter as never,
          sessionId: 'sess-v59b-gate-dt',
          sessionEventHandlers: [],
          cleanupFunctions: [],
        } as never,
        { HYBRID_NATIVE_AUDIO_PLANE: 'on', RUST_SUBBAND_AEC: 'on', SELF_VOICE_GATE: 'shadow' }
      );
      const plane = getSessionHumanAudioPlane(session);
      expect(plane).toBeDefined();
      if (!plane) return;

      // Simulate Opus MDCT phase scrambling: phase-domain Rust SubbandAec emits isDoubleTalk=true
      // even on pure speakerphone echo (low coherence).
      plane.ingestMicFrame = (f: AudioFrame) => ({
        cleanedFrame: f,
        report: null,
        vapProjection: null,
        pGenuine: 0.9,
        isDoubleTalk: true,
        wouldSuppress: false,
      });

      const rand = seededRng(5901);
      const lagHops = 14; // 140 ms lag
      const echoGain = Math.pow(10, 4 / 20); // +4 dB AGC-boosted echo
      const refHops: Int16Array[] = [];
      await Promise.all(
        Array.from({ length: 220 }, (_, h) => {
          const amp = h % 24 < 18 ? 3000 + 1800 * Math.sin(h * 0.45) : 0;
          const rBuf = new Int16Array(HOP).map(() => Math.round((rand() * 2 - 1) * amp));
          refHops.push(rBuf);
          return roomSource.captureFrame(new AudioFrame(rBuf, RATE, 1, HOP));
        })
      );

      let suppressedAfterLock = 0;
      let doubleTalkPassed = 0;
      for (let h = 0; h < 220; h++) {
        vi.advanceTimersByTime(10);
        const isCallerDoubleTalk = h >= 175 && h < 195;
        const mBuf = new Int16Array(HOP);
        const src = h >= lagHops ? refHops[h - lagHops] : undefined;
        for (let i = 0; i < HOP; i++) {
          const echo = src ? (src[i] ?? 0) * echoGain : 0;
          const caller = isCallerDoubleTalk ? (rand() * 2 - 1) * 26000 : 0;
          mBuf[i] = Math.max(-32768, Math.min(32767, Math.round(echo + caller)));
        }
        const out = micFrameTap(session, new AudioFrame(mBuf, RATE, 1, HOP), null);
        const zeroed = out.data.every((s) => s === 0);
        if (h >= 110 && h < 170 && zeroed && isEchoSuppressedNow(session)) {
          suppressedAfterLock += 1;
        }
        if (isCallerDoubleTalk && !zeroed && !isEchoSuppressedNow(session)) {
          doubleTalkPassed += 1;
        }
      }

      // Pure AGC-boosted echo MUST be suppressed despite Rust NLMS isDoubleTalk=true
      expect(suppressedAfterLock).toBeGreaterThanOrEqual(35);
      // Genuine caller double-talk (+12 dB over echo) MUST pass untouched via GateV0 gateP >= 0.73
      expect(doubleTalkPassed).toBeGreaterThanOrEqual(15);
    } finally {
      vi.useRealTimers();
    }
  });
});
