/**
 * Frontier v56:
 * 1. Greeting-time pre-Wave-2 mic tap (`echo-suppression-state.ts` + `stt-chain.ts` + `session-gate.ts`)
 *    + fast 600 ms initial `GateV0` lock: locks onto speakerphone echo during the greeting so Turn 1
 *    starts already echo-suppressed, and hands off cleanly with zero double-feeding when Wave 2 attaches.
 * 2. Speaker-verifier secondaryStreak hysteresis (`rust-human-perception.ts`): transient marginal dips
 *    (0.45-0.62, e.g. unvoiced "Wait, sorry..." onset) never blind acoustic duplex barge-in, while
 *    unmistakable secondary speakers (< 0.45) or sustained side-talk (>= 2 windows) remain blocked.
 * 3. Punctuated complete Turn-1 fast path (`first-turn-fast.ts`): commits complete punctuated Turn 1
 *    at 380 ms silence + 200 ms stability while keeping 800 ms + 500 ms for trailing-tag setup clauses.
 */
import { stt } from '@livekit/agents';
import { AudioFrame } from '@livekit/rtc-node';
import { ReadableStream, type ReadableStreamDefaultController } from 'node:stream/web';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { RustHumanPerceptionSession } from '../../../speech/turn-taking/rust-human-perception.js';
import {
  FirstTurnGate,
  PUNCTUATED_SILENCE_MS,
  SILENCE_MS,
} from '../../personas/first-turn-fast.js';
import { sttChain } from '../../personas/stt-chain.js';
import { clearEchoSuppression, isEchoSuppressedNow } from '../../shared/echo-suppression-state.js';
import {
  getSessionHumanAudioPlane,
  installSelfVoiceGate,
  micFrameTap,
} from '../self-voice-gate/session-gate.js';

class FakeAudioSource {
  queuedDuration = 0;
  async captureFrame(_frame: AudioFrame): Promise<void> {}
  clearQueue(): void {}
}

afterEach(() => {
  vi.useRealTimers();
});

describe('frontier v56: greeting echo lock, speaker hysteresis, and fast punctuated Turn 1', () => {
  it('1. sttChain feeds pre-Wave-2 mic frames during greeting to lock GateV0 in ~700 ms, then hands off to Wave 2', async () => {
    vi.useFakeTimers({ toFake: ['performance'] });
    const roomSource = new FakeAudioSource();
    const session = {
      agentState: 'speaking',
      output: { audio: { nextInChain: { audioSource: roomSource } } },
      on: vi.fn(),
      userData: {},
    };

    installSelfVoiceGate(
      {
        session,
        sessionWithEvents: session,
        sessionId: 'sess-v56-greeting',
        userId: 'user-v56',
        sessionEventHandlers: [],
        cleanupFunctions: [],
      } as never,
      { RUST_SUBBAND_AEC: 'on', RUST_ACOUSTIC_EOT: 'on' }
    );

    const plane = getSessionHumanAudioPlane(session);
    expect(plane).toBeDefined();
    if (!plane) return;
    plane.ingestMicFrame = (f: AudioFrame) => ({
      cleanedFrame: f,
      report: null,
      vapProjection: null,
      pGenuine: 0.9,
      isDoubleTalk: false,
      wouldSuppress: false,
    });

    // Burst 2.0 s greeting into roomSource at t=0.
    let seed = 13;
    const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
    const hopAmps: number[] = [];
    await Promise.all(
      Array.from({ length: 200 }, (_, h) => {
        const amp = h % 29 < 20 ? 5500 + 3000 * Math.sin(h * 0.5) : 0;
        hopAmps.push(amp);
        const ref = new Int16Array(160).map(() => Math.round(rand() * amp));
        return roomSource.captureFrame(new AudioFrame(ref, 16_000, 1, 160));
      })
    );

    let streamCtrl!: ReadableStreamDefaultController<AudioFrame>;
    const input = new ReadableStream<AudioFrame>({
      start(c) {
        streamCtrl = c;
      },
    });

    let zeroedInGreeting = 0;
    await sttChain(session as never, input, async (gatedAudio) => {
      const reader = gatedAudio.getReader();
      // Stream 180 hops (1.8 s) through sttChain BEFORE Wave 2 ever calls micFrameTap!
      for (let h = 0; h < 180; h++) {
        vi.advanceTimersByTime(10);
        const delayedAmp = h >= 14 ? (hopAmps[h - 14] ?? 0) : 0;
        const mic = new Int16Array(160).map(() =>
          Math.round(rand() * (delayedAmp / 8) + rand() * 15)
        );
        streamCtrl.enqueue(new AudioFrame(mic, 16_000, 1, 160));
        // eslint-disable-next-line no-await-in-loop
        const { value } = await reader.read();
        if (h >= 125 && delayedAmp > 0 && value?.data.every((s) => s === 0)) {
          zeroedInGreeting += 1;
        }
      }
      streamCtrl.close();
      await reader.read();
      return new ReadableStream({
        start(c) {
          c.close();
        },
      });
    });

    // GateV0 MUST lock during the 1.4 s greeting and silence speakerphone echo BEFORE Wave 2 attaches!
    expect(zeroedInGreeting).toBeGreaterThanOrEqual(20);

    // Once Wave 2 attaches at 48 kHz (WebRTC native rate, vs 16 kHz sttChain), MediaClock MUST
    // reset to 48 kHz instead of advancing 3x fast and breaking GateV0's echo alignment!
    let suppressedAt48k = 0;
    for (let h = 180; h < 200; h++) {
      vi.advanceTimersByTime(10);
      const delayedAmp = hopAmps[h - 14] ?? 0;
      const mic48k = new Int16Array(480).map(() =>
        Math.round(rand() * (delayedAmp / 8) + rand() * 15)
      );
      const out = micFrameTap(session, new AudioFrame(mic48k, 48_000, 1, 480), null);
      if (delayedAmp > 0 && out.data.every((s) => s === 0)) suppressedAt48k += 1;
    }
    expect(suppressedAt48k).toBeGreaterThanOrEqual(8);
    clearEchoSuppression(session);
    expect(isEchoSuppressedNow(session)).toBe(false);
  });

  it('2. speaker verifier hysteresis resists single marginal fricative dip (0.54) while blocking unmistakable (<0.45) or sustained side-talk', () => {
    const scores = [0.54, 0.88, 0.52, 0.51, 0.31];
    let idx = 0;
    const session = new RustHumanPerceptionSession({
      bindings: {
        NativeSessionAudioPipeline: class {
          pushReference(): void {}
          setAecAggression(): void {}
          resetTurn(): void {}
          processMicFrame(pcm: Int16Array) {
            return {
              cleanedPcm: pcm,
              pGenuine: 0.95,
              echoReturnLossDb: 0,
              lagMs: undefined,
              isDoubleTalk: false,
              wouldSuppress: false,
              perception: {
                terminalF0SlopeHzPerS: 0,
                energyTrendDbPerS: 0,
                finalSyllableLengthening: 1,
                glottalCreakIndex: 0,
                hasTrailingInhale: false,
                silenceMs: 0,
                voicedMs: 500,
                micProximityScore: 0.9,
                noiseFloorDb: -60,
              },
              entrainment: {
                tempoRatio: 1,
                gainTrimDb: 0,
                warmthShelfDb: 0,
                intimacyMode: false,
                callerEnergyDb: -18,
                callerSpeechRate: 4,
              },
            };
          }
        },
        NativeSpeakerVerifier: class {
          enrollFrame(): boolean {
            return true;
          }
          scoreFrame() {
            const s = scores[idx++] ?? 0.9;
            return {
              primarySpeakerScore: s,
              isSecondarySpeaker: s < 0.62,
              enrolled: true,
              enrolledMs: 2000,
              usingOnnx: false,
            };
          }
          reset(): void {}
        },
      },
    });

    const chunk = new Int16Array(8000).fill(4000);
    // Enroll primary caller
    session.processMicFrame(chunk, 500);
    // Window 1: marginal dip (0.54, e.g. "Wait, sorry...") -> MUST NOT blind barge-in!
    expect(session.processMicFrame(chunk, 1000).isSecondarySpeaker).toBe(false);
    // Window 2: primary returns (0.88) -> streak resets
    expect(session.processMicFrame(chunk, 1500).isSecondarySpeaker).toBe(false);
    // Window 3 + 4: two consecutive marginal dips (0.52, 0.51) -> sustained side-talk blocked!
    expect(session.processMicFrame(chunk, 2000).isSecondarySpeaker).toBe(false);
    expect(session.processMicFrame(chunk, 2500).isSecondarySpeaker).toBe(true);
    // Reset turn clears streak, then unmistakable secondary speaker (0.31) blocks immediately on window 1!
    session.resetTurn();
    expect(session.processMicFrame(chunk, 3000).isSecondarySpeaker).toBe(true);
  });

  it('3. FirstTurnGate commits complete punctuated Turn 1 at 380 ms silence while holding trailing-tag setups until 800 ms', () => {
    const T = stt.SpeechEventType;
    const mk = (text: string): stt.SpeechEvent => ({
      type: T.INTERIM_TRANSCRIPT,
      alternatives: [
        {
          language: 'en' as stt.SpeechData['language'],
          text,
          startTime: 0,
          endTime: 0,
          confidence: 0,
        },
      ],
    });

    // Complete punctuated Turn 1 -> ends at ~380 ms silence instead of 800 ms!
    let t = 0;
    const fast = new FirstTurnGate(() => t);
    const quietFrame = new Int16Array(160).fill(30);
    const loudFrame = new Int16Array(160).fill(3000);
    for (let i = 0; i < 100; i++) {
      t += 10;
      fast.onFrame(quietFrame, 10);
    }
    fast.onEvent({ type: T.START_OF_SPEECH });
    for (let i = 0; i < 110; i++) {
      t += 10;
      fast.onFrame(loudFrame, 10);
    }
    fast.onEvent(mk("Hey Ferni, it's been kind of a long day."));
    let ended = false;
    for (let i = 0; i < (PUNCTUATED_SILENCE_MS + 20) / 10; i++) {
      t += 10;
      const evs = fast.onFrame(quietFrame, 10);
      if (evs.some((e) => typeof e !== 'string' && e.type === T.END_OF_SPEECH)) ended = true;
    }
    expect(ended).toBe(true);

    // Trailing-tag setup ("...onto my keyboard.") -> MUST HOLD past 380 ms so "Again." arrives!
    let t2 = 0;
    const setup = new FirstTurnGate(() => t2);
    for (let i = 0; i < 100; i++) {
      t2 += 10;
      setup.onFrame(quietFrame, 10);
    }
    setup.onEvent({ type: T.START_OF_SPEECH });
    for (let i = 0; i < 200; i++) {
      t2 += 10;
      setup.onFrame(loudFrame, 10);
    }
    setup.onEvent(mk('My cat knocked water onto my keyboard.'));
    let setupEndedEarly = false;
    for (let i = 0; i < (SILENCE_MS - 40) / 10; i++) {
      t2 += 10;
      const evs = setup.onFrame(quietFrame, 10);
      if (evs.some((e) => typeof e !== 'string' && e.type === T.END_OF_SPEECH))
        setupEndedEarly = true;
    }
    expect(setupEndedEarly).toBe(false);
  });
});
