/**
 * Frontier v36–v38 E2E Unit Tests:
 * - v36: Auto-activates Ink-2 `frontier` (`0.78 / 0.72 / 0.48`) and Smart-Turn `60 ms` / `200 ms`
 *        sub-second commit when `SMART_TURN_VAD_EOT=on` + `SPECULATIVE_PREWARM_ACTUATOR=on`
 *        (matching live `ferni-prod` where `PREEMPTIVE_SUBSECOND_BRIDGE` and `HUMAN_DELIGHT_PRESENCE` are off).
 * - v37: Voiced-only speaker verification prevents silence+consonant onset from false-latching
 *        `isSecondarySpeaker=true`, live 16 kHz `t5` consonant onset (`80 ms` of `0.18-0.29` ZCR)
 *        yields at `220 ms` while surviving all backchannels (`<= 20 ms` transient), and
 *        `DuplexMixerOutput.immediateYieldFlush()` passes `dropCut=true` to synchronously drain
 *        both `ResumeBufferOutput.dropCutReply()` and `rtc.AudioSource.clearQueue()`.
 * - v38: Canonical stock-opener family dedup strips bare `"Oh,"` and `"[laughter] Oh,"` on
 *        subsequent turns after an initial `"Oh man,"` opener.
 */

import { ReadableStream } from 'node:stream/web';
import { describe, expect, it, vi } from 'vitest';
import { voice } from '@livekit/agents';
import { INK_TURN_PROFILES, inkTurnProfile } from '../../model-provider/cartesia-cascade.js';
import { RustHumanPerceptionSession } from '../../../speech/turn-taking/rust-human-perception.js';
import { createFastYieldAcousticTracker } from '../duplex-fast-yield.js';
import { DuplexMixerOutput } from '../duplex-mixer-output.js';
import { attachSmartTurnVadEot } from '../smart-turn-vad-eot.js';
import { withSonicMicroDisfluency } from '../sonic-micro-disfluency.js';

async function collectText(stream: ReadableStream<unknown>): Promise<string> {
  const reader = stream.getReader();
  let out = '';
  for (;;) {
    // eslint-disable-next-line no-await-in-loop -- streaming reader pull loop
    const { done, value } = await reader.read();
    if (done) break;
    const chunk = value as { delta?: { content?: string } };
    if (chunk.delta?.content) out += chunk.delta.content;
  }
  return out;
}

function makeStream(chunks: string[]): ReadableStream<unknown> {
  return new ReadableStream({
    start(ctrl) {
      for (const text of chunks) ctrl.enqueue({ delta: { content: text } });
      ctrl.close();
    },
  });
}

describe('Frontier v36–v38 — Prod Sub-Second Commit, Unblocked 220ms Barge-In & Bare-Oh Dedup', () => {
  it('v36: activates Ink-2 frontier profile and 60ms/200ms Smart-Turn floors under prod flags (SPECULATIVE_PREWARM_ACTUATOR=on)', async () => {
    const prodEnv = {
      SMART_TURN_VAD_EOT: 'on',
      SPECULATIVE_PREWARM_ACTUATOR: 'on',
      PREEMPTIVE_SUBSECOND_BRIDGE: 'off',
      HUMAN_DELIGHT_PRESENCE: 'off',
    };
    expect(inkTurnProfile(prodEnv)).toEqual(INK_TURN_PROFILES.frontier);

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
        probability: 0.84,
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
        sessionId: 'sess-v36-prod',
        sessionWithEvents: fakeEvents,
        sessionEventHandlers: [],
        cleanupFunctions: [],
        userId: undefined,
      },
      plane,
      endpointActuator,
      prodEnv
    );

    // Unpunctuated vad_end with prob 0.84 holds at 200 ms (down from 320 ms)
    handlers.get('user_input_transcribed')?.({
      transcript: 'My manager moved the deadline up to Friday',
      isFinal: false,
    });
    handlers.get('user_state_changed')?.({ newState: 'listening' });
    // Punctuated final transcript commits at 60 ms (down from 120 ms)
    handlers.get('user_input_transcribed')?.({
      transcript: 'My manager moved the deadline up to Friday.',
      isFinal: true,
    });

    expect(appliedWaits).toEqual([200, 60]);
  });

  it('v37: ignores silence in speaker verification, yields on 16kHz t5 consonant onset at 220ms, and runs dropCut+clearQueue', () => {
    const scoreFrame = vi.fn(() => ({
      primarySpeakerScore: 0.32,
      isSecondarySpeaker: true,
      enrolled: true,
      enrolledMs: 2000,
      usingOnnx: false,
    }));
    const enrollFrame = vi.fn(() => true);
    let silenceMs = 0;
    let energyDb = -20;
    const perception = new RustHumanPerceptionSession({
      bindings: {
        NativeSessionAudioPipeline: class {
          pushReference(): void {}
          setAecAggression(): void {}
          resetTurn(): void {}
          processMicFrame(samples: Int16Array) {
            return {
              cleanedPcm: samples,
              pGenuine: 1.0,
              echoReturnLossDb: 0,
              isDoubleTalk: false,
              wouldSuppress: false,
              perception: {
                terminalF0SlopeHzPerS: 0,
                energyTrendDbPerS: 0,
                finalSyllableLengthening: 1,
                glottalCreakIndex: 0,
                hasTrailingInhale: false,
                silenceMs,
                voicedMs: 20,
                micProximityScore: 0.8,
                noiseFloorDb: -60,
                sceneEvent: null,
              },
              entrainment: {
                tempoRatio: 1,
                gainTrimDb: 0,
                warmthShelfDb: 0,
                intimacyMode: false,
                callerEnergyDb: energyDb,
                callerSpeechRate: 4,
              },
            };
          }
        },
        NativeSpeakerVerifier: class {
          enrollFrame = enrollFrame;
          scoreFrame = scoreFrame;
          reset(): void {}
        },
      },
    });

    // Enroll on active voiced speech
    perception.processMicFrame(new Int16Array(8000), 500);
    expect(enrollFrame).toHaveBeenCalledTimes(1);

    // Silence frames (-80 dBFS, silenceMs: 400) must NEVER feed speakerBuffer or latch secondary
    silenceMs = 400;
    energyDb = -80;
    const silentRep = perception.processMicFrame(new Int16Array(8000), 1000);
    expect(scoreFrame).not.toHaveBeenCalled();
    expect(silentRep.isSecondarySpeaker).toBe(false);

    // Live 16 kHz t5 trace ("Wait, sorry...": 80 ms of 0.18-0.29 ZCR followed by vowel) yields at 220 ms
    const tracker = createFastYieldAcousticTracker();
    const tuning = { bargeInMinSpeechMs: 260, route: 'unknown' };
    const t5Trace16k = [
      { rmsDb: -28.2, zcr: 0.2738 },
      { rmsDb: -25.3, zcr: 0.2915 },
      { rmsDb: -26.7, zcr: 0.2727 },
      { rmsDb: -23.9, zcr: 0.1787 },
      ...Array.from({ length: 10 }, () => ({ rmsDb: -14.0, zcr: 0.016 })),
    ];
    let yieldMs: number | null = null;
    for (let i = 0; i < t5Trace16k.length; i++) {
      if (tracker.observeSpeech(20, tuning, t5Trace16k[i]).shouldYield && yieldMs === null) {
        yieldMs = (i + 1) * 20;
      }
    }
    expect(yieldMs).toBe(220);

    // Backchannels with a single 20 ms transient above 0.08 ZCR (live t2 Mm-hmm) still survive 100%
    tracker.reset();
    for (let i = 0; i < 20; i++) {
      const zcr = i === 0 ? 0.0928 : 0.022;
      expect(tracker.observeSpeech(20, tuning, { rmsDb: -13.0, zcr }).shouldYield).toBe(false);
    }

    // DuplexMixerOutput.immediateYieldFlush passes dropCut=true -> calls pauseNow, dropCutReply, clearQueue
    const order: string[] = [];
    const clearQueue = vi.fn(() => order.push('clearQueue'));
    class FakeRoomOutput extends voice.AudioOutput {
      readonly audioSource = { queuedDuration: 80, clearQueue };
      constructor() {
        super(24000, undefined, { pause: true });
      }
      async captureFrame(): Promise<void> {}
      flush(): void {}
      clearBuffer(): void {}
    }
    class FakeResumeOutput extends voice.AudioOutput {
      constructor() {
        super(24000, new FakeRoomOutput(), { pause: true });
      }
      async captureFrame(): Promise<void> {}
      flush(): void {}
      pauseNow(): void {
        order.push('pauseNow');
      }
      dropCutReply(): void {
        order.push('dropCutReply');
      }
      clearBuffer(): void {
        order.push('clearBuffer');
      }
    }
    const inner = new FakeResumeOutput();
    const prevYield = process.env.DUPLEX_FAST_YIELD;
    const prevDirect = process.env.DIRECT_RUST_WEBRTC_OUTPUT;
    try {
      process.env.DUPLEX_FAST_YIELD = 'on';
      process.env.DIRECT_RUST_WEBRTC_OUTPUT = 'on';
      const fakePlane = {
        flags: { vocalEntrainment: false },
        setOverlapState: vi.fn(),
        pushReferenceFrame: vi.fn(),
      } as unknown as ConstructorParameters<typeof DuplexMixerOutput>[1];
      const mixer = new DuplexMixerOutput(inner, fakePlane);
      mixer.immediateYieldFlush();
    } finally {
      if (prevYield === undefined) delete process.env.DUPLEX_FAST_YIELD;
      else process.env.DUPLEX_FAST_YIELD = prevYield;
      if (prevDirect === undefined) delete process.env.DIRECT_RUST_WEBRTC_OUTPUT;
      else process.env.DIRECT_RUST_WEBRTC_OUTPUT = prevDirect;
    }
    expect(order).toEqual(['pauseNow', 'dropCutReply', 'clearQueue', 'clearBuffer']);
  });

  it('v38: strips bare "Oh," and "[laughter] Oh," across turns after an initial "Oh man," opener', async () => {
    const env = { SONIC_MICRO_DISFLUENCY: 'on' };
    const sid = 'sess-v38-bare-oh';
    const chatCtx = {
      items: [{ type: 'message', role: 'user', textContent: 'My cat knocked water on my laptop.' }],
    };

    const t1 = await collectText(
      withSonicMicroDisfluency(
        makeStream(['Oh man, keyboards and water are sworn enemies.']),
        chatCtx,
        sid,
        'ferni',
        env
      )
    );
    const t2 = await collectText(
      withSonicMicroDisfluency(
        makeStream(['Oh, she definitely knew what she was doing.']),
        chatCtx,
        sid,
        'ferni',
        env
      )
    );
    const t3 = await collectText(
      withSonicMicroDisfluency(
        makeStream(['[laughter] Oh, honestly, every houseplant I owned met the same fate.']),
        chatCtx,
        sid,
        'ferni',
        env
      )
    );

    expect(t1).toContain('Oh man,');
    expect(t2).not.toMatch(/^Oh,/i);
    expect(t2).toMatch(/she definitely knew/i);
    expect(t3).toBe('[laughter] Honestly, every houseplant I owned met the same fate.');
  });
});
