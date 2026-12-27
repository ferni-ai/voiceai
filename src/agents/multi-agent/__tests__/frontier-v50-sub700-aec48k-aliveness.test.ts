/**
 * Frontier v50 live-prod telemetry fixes:
 * 1. MultimodalEOT 0.56 < 0.58 cliff on fast punctuated STT finals (<280 ms silence).
 * 2. 48 kHz WebRTC -> 16 kHz resampling into Rust `NativeSessionAudioPipeline` / `SubbandAec`
 *    so speakerphone echo (-18 dB, 120 ms) locks cleanly and stops cutting replies mid-sentence.
 * 3. Two-syllable backchannel ("uh-huh") survival vs real multi-burst interruption ("Wait, sorry...").
 * 4. Playful laughter through leading `<emotion>` tags + `"looked me right in the eye"` cue.
 */
import { describe, expect, it, vi } from 'vitest';
import { ReadableStream } from 'node:stream/web';
import {
  createMultimodalEotEvaluator,
  resamplePcmTo16k,
  RustHumanPerceptionSession,
} from '../../../speech/turn-taking/index.js';
import { scoreLocalConditioned } from '../../../speech/turn-taking/multimodal-eot.js';
import { createFastYieldAcousticTracker } from '../duplex-fast-yield.js';
import { buildHumanMicroSpeechDirective } from '../human-micro-speech.js';
import {
  cleanupSonicMicroDisfluencySession,
  withSonicMicroDisfluency,
} from '../sonic-micro-disfluency.js';

function makeStream(chunks: string[]): ReadableStream<string> {
  return new ReadableStream<string>({
    start(controller) {
      for (const c of chunks) controller.enqueue(c);
      controller.close();
    },
  });
}

async function drain(stream: ReadableStream<unknown>): Promise<string> {
  const reader = stream.getReader();
  let out = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    out += typeof value === 'string' ? value : '';
  }
  return out;
}

describe('frontier v50: sub-700ms EOU, 48kHz Rust AEC resampling, and vocal aliveness', () => {
  it('1. exits the 0.56 < 0.58 cliff on fast punctuated >=3-word finals (<280ms silence) while still holding 1-word & continuation turns', async () => {
    const fastFinished = scoreLocalConditioned({
      priorAgentUtterance: 'How is your afternoon going?',
      callerTranscript: 'She looked me right in the eye while she did it.',
      silenceMs: 140,
      channel: 'web',
    });
    expect(fastFinished.reason).toBe('terminal_punctuation');
    expect(fastFinished.probability).toBeGreaterThanOrEqual(0.58);

    // Fallback path (when LiveKit TURN_DETECTOR=off in prod) must also commit immediately
    const eot = createMultimodalEotEvaluator({
      primaryPredictor: async () => {
        throw new Error('local_detector_disabled');
      },
    });
    const decision = await eot.evaluate({
      priorAgentUtterance: 'How is your afternoon going?',
      callerTranscript: 'She looked me right in the eye while she did it.',
      silenceMs: 140,
      channel: 'web',
    });
    expect(decision.action).toBe('end_turn');
    expect(decision.recommendedWaitMs).toBe(0);

    // Short 1-word "Yeah." at 140ms still holds naturally
    const briefAck = await eot.evaluate({
      priorAgentUtterance: 'How is your afternoon going?',
      callerTranscript: 'Yeah.',
      silenceMs: 140,
      channel: 'web',
    });
    expect(briefAck.action).toBe('hold_turn');

    // Trailing connector or breath cue still holds naturally
    const breathHold = await eot.evaluate({
      priorAgentUtterance: 'How is your afternoon going?',
      callerTranscript: 'She looked me right in the eye.',
      silenceMs: 140,
      channel: 'web',
      waveformHints: { hasTrailingBreath: true },
    });
    expect(breathHold.action).toBe('hold_turn');
  });

  it('2. resamples 48 kHz WebRTC mic frames down to 16 kHz before NativeSessionAudioPipeline & SubbandAec', () => {
    const n48 = 960; // 20 ms @ 48 kHz
    const src48 = new Int16Array(n48);
    for (let i = 0; i < n48; i++) src48[i] = 12000;
    const decimated = resamplePcmTo16k(src48, 48_000);
    expect(decimated.length).toBe(320); // exact 20 ms @ 16 kHz
    expect(decimated[0]).toBe(12000);

    // Zero-copy pass-through when already 16 kHz
    const src16 = new Int16Array(320);
    expect(resamplePcmTo16k(src16, 16_000)).toBe(src16);

    // Verify RustHumanPerceptionSession passes 320-sample 16 kHz PCM into native pipeline
    const processMicFrame = vi.fn((pcm: Int16Array) => ({
      cleanedPcm: pcm,
      pGenuine: 0.9,
      echoReturnLossDb: 12,
      lagMs: 120,
      isDoubleTalk: false,
      wouldSuppress: false,
      perception: {
        terminalF0SlopeHzPerS: 0,
        energyTrendDbPerS: 0,
        finalSyllableLengthening: 1,
        glottalCreakIndex: 0,
        hasTrailingInhale: false,
        silenceMs: 0,
        voicedMs: 20,
        micProximityScore: 0.7,
        noiseFloorDb: -60,
        sceneEvent: null,
      },
      entrainment: {
        tempoRatio: 1,
        gainTrimDb: 0,
        warmthShelfDb: 0,
        intimacyMode: false,
        callerEnergyDb: -22,
        callerSpeechRate: 4,
      },
    }));
    const session = new RustHumanPerceptionSession({
      bindings: {
        NativeSessionAudioPipeline: class {
          pushReference = vi.fn();
          setAecAggression = vi.fn();
          resetTurn = vi.fn();
          processMicFrame = processMicFrame;
        } as never,
      },
    });
    session.processMicFrame(src48, 20, 48_000);
    expect(processMicFrame).toHaveBeenCalledTimes(1);
    expect((processMicFrame.mock.calls[0]?.[0] as Int16Array).length).toBe(320);
  });

  it('3. survives 2-syllable "uh-huh" backchannel (140ms + 140ms dip + 140ms) while still yielding on real "Wait, sorry..." multi-burst', () => {
    const tuning = { bargeInMinSpeechMs: 460, route: 'web' };

    // 2-syllable "uh-huh": 140 ms + 140 ms dip + 140 ms = 280 ms voiced -> MUST NOT YIELD
    const bcTracker = createFastYieldAcousticTracker();
    for (let t = 20; t <= 420; t += 20) {
      const speaking = t <= 140 || t > 280;
      if (speaking) {
        const v = bcTracker.observeSpeech(20, tuning);
        expect(v.shouldYield, `2-syllable uh-huh at t=${t}`).toBe(false);
      } else {
        bcTracker.observeQuiet(20);
      }
    }

    // Real "Wait, [280ms] sorry...": 340 ms + 280 ms gap + 40 ms -> MUST YIELD at 660 ms
    const intTracker = createFastYieldAcousticTracker();
    let yieldedAt: number | null = null;
    for (let t = 20; t <= 720; t += 20) {
      const speaking = t <= 340 || t > 620;
      if (speaking) {
        const v = intTracker.observeSpeech(20, tuning);
        if (v.shouldYield && yieldedAt === null) yieldedAt = t;
      } else {
        intTracker.observeQuiet(20);
      }
    }
    expect(yieldedAt).toBe(640);
  });

  it('4. preserves playful [laughter] injection behind leading <emotion> tags and matches "looked me right in the eye"', async () => {
    const sid = 'sess-v50-laugh';
    cleanupSonicMicroDisfluencySession(sid);
    const env = { SONIC_MICRO_DISFLUENCY: 'on', LAUGH_CAP: 'on', LIVING_SONIC_TEXTURE: 'on' };
    const chatCtx = {
      items: [
        {
          type: 'message',
          role: 'user',
          textContent: 'She looked me right in the eye while she did it.',
        },
      ],
    };

    const out = await drain(
      withSonicMicroDisfluency(
        makeStream(['<emotion value="amused"/> They always know the exact worst moment, truly.']),
        chatCtx,
        sid,
        'ferni',
        env
      )
    );
    expect(out).toContain('<emotion value="amused"/> [laughter] Heh, ');

    const dir = buildHumanMicroSpeechDirective({
      sessionId: sid,
      personaId: 'ferni',
      transcript: 'She looked me right in the eye while she did it.',
      turnIndex: 2,
      env,
    });
    expect(dir?.mood).toBe('playful');
    expect(dir?.allowLaughterTag).toBe(true);
    cleanupSonicMicroDisfluencySession(sid);
  });

  it('5. real Rust SubbandAec locks onto 48 kHz -18 dB 120 ms speakerphone echo after 16 kHz resampling', () => {
    const session = new RustHumanPerceptionSession({ aecEnabled: true });
    if (!session.isNativePipelineActive) return;

    // 24 kHz TTS reference (480 samples = 20 ms) + 48 kHz mic (960 samples = 20 ms) delayed 120 ms at -18 dB
    const refFrames: Int16Array[] = [];
    let seed = 1337;
    const rand = (): number => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return (seed / 0xffffffff) * 2 - 1;
    };

    let suppressedCount = 0;
    let lockedLagMs: number | null = null;
    for (let f = 0; f < 100; f++) {
      // Speech-like amplitude-modulated reference at 24 kHz
      const envGain = 0.25 + 0.75 * Math.abs(Math.sin(f * 0.25));
      const ref24 = new Int16Array(480);
      for (let i = 0; i < 480; i++) {
        ref24[i] = Math.round(
          (Math.sin((2 * Math.PI * 320 * (f * 480 + i)) / 24_000) * 0.6 + rand() * 0.4) *
            12000 *
            envGain
        );
      }
      refFrames.push(ref24);
      session.pushReferenceAudio(ref24, 24_000);

      // Build 48 kHz mic frame = 120 ms (6 frames) delayed copy of ref24 upsampled 2x at -18 dB (0.126x)
      const mic48 = new Int16Array(960);
      const echoRef = refFrames[f - 6];
      if (echoRef) {
        for (let i = 0; i < 480; i++) {
          const val = Math.round(echoRef[i] * 0.126);
          mic48[i * 2] = val;
          mic48[i * 2 + 1] = val;
        }
      }
      const rep = session.processMicFrame(mic48, f * 20, 48_000);
      if (f >= 60 && rep.wouldSuppress) suppressedCount += 1;
      if (rep.lagMs !== null) lockedLagMs = rep.lagMs;
    }

    expect(lockedLagMs).not.toBeNull();
    expect(lockedLagMs!).toBeGreaterThanOrEqual(80);
    expect(lockedLagMs!).toBeLessThanOrEqual(160);
    expect(suppressedCount).toBeGreaterThan(20);
  });
});
