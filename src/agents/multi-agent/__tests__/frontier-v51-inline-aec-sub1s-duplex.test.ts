/**
 * Frontier v51:
 * 1. Inline Rust SubbandAec echo gate (`echo-suppression-state.ts` + `stt-chain.ts` + `session-gate.ts`):
 *    silences confirmed single-talk speakerphone echo before LiveKit STT, backchannel, and prosody
 *    while passing double-talk & clean caller speech 100% untouched.
 * 2. Tightened Silero VAD silence floor (220 ms when SMART_TURN_VAD_EOT + PREEMPTIVE_SUBSECOND_BRIDGE).
 * 3. True 16 kHz ZCR consonant fast-yield (`CONSONANT_MIN_ZCR = 0.12`) + overlap-arbiter double-talk
 *    protection (never let a transient double-talk speaker dip override "wait"/"sorry" or prob >= 0.80).
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AudioFrame } from '@livekit/rtc-node';
import { ReadableStream, type ReadableStreamDefaultController } from 'node:stream/web';
import { classifyOverlap } from '../../../speech/turn-taking/index.js';
import {
  clearEchoSuppression,
  isEchoSuppressedNow,
  markEchoSuppressed,
} from '../../shared/echo-suppression-state.js';
import { defaultVadMinSilenceMs } from '../../shared/vad-cache.js';
import { sttChain } from '../../personas/stt-chain.js';
import { installSelfVoiceGate, micFrameTap } from '../self-voice-gate/session-gate.js';

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('frontier v51: inline SubbandAec echo gate, 220ms VAD floor, and duplex talk-over', () => {
  it('1. sttChain silences frames during confirmed single-talk echo and passes clean speech untouched', async () => {
    vi.stubEnv('RUST_SUBBAND_AEC', 'on');
    const session = { userData: {} };
    const loudPcm = new Int16Array(320).fill(9000);
    const frame1 = new AudioFrame(new Int16Array(loudPcm), 16_000, 1, 320);
    const frame2 = new AudioFrame(new Int16Array(loudPcm), 16_000, 1, 320);

    const seen: Int16Array[] = [];
    let streamCtrl!: ReadableStreamDefaultController<AudioFrame>;
    const input = new ReadableStream<AudioFrame>({
      start(controller) {
        streamCtrl = controller;
      },
    });

    await sttChain(session as never, input, async (gatedAudio) => {
      const reader = gatedAudio.getReader();
      markEchoSuppressed(session, true, performance.now());
      streamCtrl.enqueue(frame1);
      const r1 = await reader.read();
      if (r1.value) seen.push(new Int16Array(r1.value.data));

      markEchoSuppressed(session, false, performance.now());
      streamCtrl.enqueue(frame2);
      const r2 = await reader.read();
      if (r2.value) seen.push(new Int16Array(r2.value.data));

      streamCtrl.close();
      await reader.read();
      return new ReadableStream({
        start(c) {
          c.close();
        },
      });
    });

    expect(seen).toHaveLength(2);
    // Frame 1 (confirmed echo) -> all zeros (same cadence, zero phantom STT)
    expect(seen[0]?.every((s) => s === 0)).toBe(true);
    // Frame 2 (clean caller speech / double-talk) -> untouched 9000 samples
    expect(seen[1]?.[0]).toBe(9000);
    clearEchoSuppression(session);
    expect(isEchoSuppressedNow(session)).toBe(false);
  });

  it('2. tightens Silero VAD hangover to 220 ms when SMART_TURN_VAD_EOT + PREEMPTIVE_SUBSECOND_BRIDGE are on', () => {
    vi.stubEnv('VAD_MIN_SILENCE_MS', '');
    vi.stubEnv('SMART_TURN_VAD_EOT', 'on');
    vi.stubEnv('PREEMPTIVE_SUBSECOND_BRIDGE', 'off');
    expect(defaultVadMinSilenceMs()).toBe(300);

    vi.stubEnv('PREEMPTIVE_SUBSECOND_BRIDGE', 'on');
    expect(defaultVadMinSilenceMs()).toBe(220);

    vi.stubEnv('VAD_MIN_SILENCE_MS', '250');
    expect(defaultVadMinSilenceMs()).toBe(250);
  });

  it('3. live 16 kHz consonant barge-in (~1,600 Hz ZCR=0.20) yields fast while 16 kHz vowel backchannel (~500 Hz ZCR=0.06) survives', () => {
    const env = {
      DUPLEX_AUDIO_MIXER: 'on',
      DUPLEX_FAST_YIELD: 'on',
      DUPLEX_FAST_BARGE_IN_FLUSH: 'on',
    };
    const interrupt = vi.fn();
    const session = {
      agentState: 'speaking',
      _activity: { currentSpeech: { allowInterruptions: true, interrupted: false } },
      interrupt,
      output: { audio: null },
      on: vi.fn(),
    };
    installSelfVoiceGate(
      {
        session,
        sessionWithEvents: session,
        sessionId: 'sess-v51-zcr16',
        userId: 'user-v51',
        sessionEventHandlers: [],
        cleanupFunctions: [],
      } as never,
      env
    );

    const n16 = 320; // 20 ms @ 16 kHz (matches agent-setup.ts AudioStream)
    // 540 ms voiced vowel backchannel (~500 Hz -> ZCR 0.0625 < 0.12) -> MUST SURVIVE!
    const bcBuf = new Int16Array(n16);
    for (let i = 0; i < n16; i++) {
      bcBuf[i] = Math.round(Math.sin((2 * Math.PI * 500 * i) / 16_000) * 5000);
    }
    const bcFrame = new AudioFrame(bcBuf, 16_000, 1, n16);
    for (let k = 0; k < 27; k++) micFrameTap(session, bcFrame, null);
    expect(interrupt).not.toHaveBeenCalled();

    // 500 ms quiet reset then 240 ms crisp 1,600 Hz consonant barge-in ("Wait, sorry..." -> ZCR 0.20 >= 0.12) -> MUST YIELD!
    const quiet = new AudioFrame(new Int16Array(n16), 16_000, 1, n16);
    for (let k = 0; k < 25; k++) micFrameTap(session, quiet, null);

    const consBuf = new Int16Array(n16);
    for (let i = 0; i < n16; i++) {
      consBuf[i] = Math.round(Math.sin((2 * Math.PI * 1600 * i) / 16_000) * 7000);
    }
    const consFrame = new AudioFrame(consBuf, 16_000, 1, n16);
    for (let k = 0; k < 12; k++) micFrameTap(session, consFrame, null);
    expect(interrupt).toHaveBeenCalledTimes(1);
  });

  it('4. overlap-arbiter never lets a double-talk speaker dip override explicit interrupt starters or prob >= 0.80, while shielding 0.75 brief backchannel pops', () => {
    // Real interrupt with transient speaker-verifier dip during double-talk -> genuine_interrupt!
    const realInt = classifyOverlap({
      transcript: 'Wait, sorry, hold on',
      agentSpokenText: 'First how about a rugged thermos for her hikes.',
      overlapDurationMs: 600,
      isSecondarySpeaker: true,
      primarySpeakerScore: 0.48,
      modelInterruptProb: 0.85,
      sessionId: 'sess-v51-arb',
    });
    expect(realInt.classification).toBe('genuine_interrupt');
    expect(realInt.shouldInterrupt).toBe(true);

    // Zero-word brief 180ms backchannel pop at prob 0.75 -> held as backchannel!
    const briefPop = classifyOverlap({
      transcript: '',
      agentSpokenText: 'First how about a rugged thermos for her hikes.',
      overlapDurationMs: 180,
      onsetDurationMs: 180,
      vadSpeechProb: 0.82,
      snrDb: 12,
      modelInterruptProb: 0.75,
      sessionId: 'sess-v51-arb',
    });
    expect(briefPop.shouldInterrupt).toBe(false);
  });
});
