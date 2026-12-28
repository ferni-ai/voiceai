import { EventEmitter } from 'node:events';
import { describe, expect, it, vi } from 'vitest';
import { voice } from '@livekit/agents';
import { AudioFrame } from '@livekit/rtc-node';
import {
  OtlpTraceExporter,
  serializeOtlpTracePayload,
} from '../../../observability/tracing/otlp-exporter.js';
import type { VoiceSpan } from '../../../observability/tracing/voice-span-recorder.js';
import { VoiceTremorDetector } from '../../../speech/audio-processing/voice-tremor.js';
import { VolumeDynamicsTracker } from '../../../speech/audio-processing/volume-dynamics.js';
import { calculateEnergy } from '../../../speech/audio-prosody/feature-extraction.js';
import { RustHumanPerceptionSession } from '../../../speech/turn-taking/rust-human-perception.js';
import { RustVapProjectionSession } from '../../../speech/turn-taking/rust-vap-projection.js';
import { installSelfVoiceGate, micFrameTap } from '../self-voice-gate/session-gate.js';

class StubAudioOutput extends voice.AudioOutput {
  constructor() {
    super(16_000, undefined, { pause: true });
  }
  async captureFrame(): Promise<void> {}
  flush(): void {}
  clearBuffer(): void {}
  pause(): void {}
  resume(): void {}
}

describe('Frontier v44 — 48 kHz ZCR Backchannel Survival, Raw Tremor Calibration, Async ONNX & OTLP', () => {
  it('survives 48 kHz voiced backchannel (560 ms) while yielding on crisp 48 kHz consonant barge-in at 220 ms', () => {
    const events = new EventEmitter();
    const inner = new StubAudioOutput();
    const interrupt = vi.fn();
    const session = {
      agentState: 'speaking',
      _activity: { currentSpeech: { allowInterruptions: true, interrupted: false } },
      output: { audio: inner },
      interrupt,
      updateOptions: vi.fn(),
    };
    const env = {
      DUPLEX_AUDIO_MIXER: 'on',
      DUPLEX_FAST_BARGE_IN_FLUSH: 'on',
      DUPLEX_FAST_YIELD: 'on',
      RUST_SUBBAND_AEC: 'on',
    };
    installSelfVoiceGate(
      {
        session,
        sessionWithEvents: events,
        sessionId: 'sess-v44-zcr48',
        userId: 'user-v44',
        sessionEventHandlers: [],
        cleanupFunctions: [],
      } as never,
      env
    );

    const n48 = 960; // 20 ms @ 48 kHz
    // Voiced vowel backchannel at 48 kHz (600 Hz formant + soft 12 kHz air hiss) for 560 ms -> MUST SURVIVE!
    const bcBuf = new Int16Array(n48);
    for (let i = 0; i < n48; i++) {
      const vowel = Math.sin((2 * Math.PI * 600 * i) / 48_000) * 6500;
      const hiss = Math.sin((2 * Math.PI * 12_000 * i) / 48_000) * 600;
      bcBuf[i] = Math.round(vowel + hiss);
    }
    const bcFrame = new AudioFrame(bcBuf, 48_000, 1, n48);
    for (let k = 0; k < 28; k++) micFrameTap(session, bcFrame, null);
    expect(interrupt).not.toHaveBeenCalled();

    // Quiet gap (500 ms) then crisp consonant barge-in (~2,800 Hz @ 48 kHz) -> MUST YIELD within 240 ms!
    const quiet = new AudioFrame(new Int16Array(n48), 48_000, 1, n48);
    for (let k = 0; k < 25; k++) micFrameTap(session, quiet, null);

    const consBuf = new Int16Array(n48);
    for (let i = 0; i < n48; i++) {
      consBuf[i] = Math.round(Math.sin((2 * Math.PI * 2800 * i) / 48_000) * 8000);
    }
    const consFrame = new AudioFrame(consBuf, 48_000, 1, n48);
    for (let k = 0; k < 12; k++) micFrameTap(session, consFrame, null);
    expect(interrupt).toHaveBeenCalledTimes(1);
  });

  it('does not flag clean smooth-intonation speech or silence-padded normal speech as tears/soft', () => {
    const sr = 16_000;
    // 2 s normal speech (-26 dBFS active RMS) with smooth intonation glide + 1 s leading/trailing silence
    const samples = new Float32Array(sr * 3);
    let phase = 0;
    for (let i = sr / 2; i < sr * 2.5; i++) {
      const t = (i - sr / 2) / (sr * 2);
      const freq = 140 + 55 * Math.sin(Math.PI * t);
      phase += (2 * Math.PI * freq) / sr;
      samples[i] = 0.07 * Math.sin(phase) + 0.025 * Math.sin(2 * phase);
    }

    const tremor = new VoiceTremorDetector().analyzeAudio(samples, sr);
    expect(tremor.possibleTears).toBe(false);

    const vol = new VolumeDynamicsTracker().recordFromAudioSamples(samples, sr, 'normal sentence');
    expect(vol.currentLevel).toBe('normal');
    expect(vol.onSensitiveTopic).toBe(false);

    // Silence-padded prosody calculateEnergy must stay above -35 dBFS (not dragged into soft/whisper)
    const prosodyEnergy = calculateEnergy(samples);
    expect(prosodyEnergy.mean).toBeGreaterThan(-30);
  });

  it('dispatches speaker verification and VAP ONNX asynchronously off the event loop', async () => {
    const enrollAsync = vi.fn(async () => true);
    const scoreAsync = vi.fn(async () => ({
      primarySpeakerScore: 0.91,
      isSecondarySpeaker: false,
      enrolled: true,
      enrolledMs: 2000,
      usingOnnx: true,
    }));
    const enrollSync = vi.fn(() => true);
    const scoreSync = vi.fn(() => ({
      primarySpeakerScore: 0.9,
      isSecondarySpeaker: false,
      enrolled: true,
      enrolledMs: 2000,
      usingOnnx: false,
    }));

    const perception = new RustHumanPerceptionSession({
      sampleRate: 16_000,
      bindings: {
        NativeSessionAudioPipeline: class {
          pushReference(): void {}
          setAecAggression(): void {}
          resetTurn(): void {}
          processMicFrame(pcm: Int16Array) {
            return {
              cleanedPcm: pcm,
              pGenuine: 0.96,
              echoReturnLossDb: 0,
              lagMs: null,
              isDoubleTalk: false,
              wouldSuppress: false,
              perception: {
                terminalF0SlopeHzPerS: 0,
                energyTrendDbPerS: 0,
                finalSyllableLengthening: 1,
                glottalCreakIndex: 0,
                hasTrailingInhale: false,
                silenceMs: 0,
                voicedMs: 200,
                micProximityScore: 0.8,
                noiseFloorDb: -60,
                sceneEvent: null,
              },
              entrainment: {
                tempoRatio: 1,
                gainTrimDb: 0,
                warmthShelfDb: 0,
                intimacyMode: false,
                callerEnergyDb: -18,
                callerSpeechRate: 3,
              },
            };
          }
        },
        NativeSpeakerVerifier: class {
          enrollFrame = enrollSync;
          enrollFrameAsync = enrollAsync;
          scoreFrame = scoreSync;
          scoreFrameAsync = scoreAsync;
          reset(): void {}
        },
      },
    });

    // Feed 500 ms (8,000 samples) -> triggers enrollFrameAsync, NEVER sync enrollFrame
    perception.processMicFrame(new Int16Array(8_000), 1000, 16_000);
    expect(enrollAsync).toHaveBeenCalledTimes(1);
    expect(enrollSync).not.toHaveBeenCalled();
    await new Promise((r) => setImmediate(r));

    // Next 500 ms -> triggers scoreFrameAsync, NEVER sync scoreFrame
    perception.processMicFrame(new Int16Array(8_000), 1500, 16_000);
    expect(scoreAsync).toHaveBeenCalledTimes(1);
    expect(scoreSync).not.toHaveBeenCalled();

    // VAP uses step20MsFast + 10 Hz refreshOnnxAsync (never sync step20Ms)
    const stepSync = vi.fn();
    const stepFast = vi.fn(() => ({
      pNowCaller: 0.8,
      pFutureCaller: 0.2,
      pShift: 0.7,
      pHold: 0.1,
      pBackchannel: 0.05,
      pInterrupt: 0.0,
      speculativeTrigger: true,
      backchannelTrigger: false,
      entropy: 2.1,
      usingOnnx: true,
    }));
    const refreshAsync = vi.fn(async () => true);
    const vap = new RustVapProjectionSession({
      ctor: class {
        step20Ms = stepSync;
        step20MsFast = stepFast;
        refreshOnnxAsync = refreshAsync;
        reset(): void {}
      } as never,
    });
    for (let i = 0; i < 5; i++) {
      vap.step20ms({
        callerActivity: 0.8,
        agentActivity: 0,
        terminalF0SlopeHzPerS: -60,
        energyTrendDbPerS: -12,
        finalSyllableLengthening: 1.35,
        hasTrailingInhale: false,
      });
    }
    expect(stepFast).toHaveBeenCalledTimes(5);
    expect(stepSync).not.toHaveBeenCalled();
    expect(refreshAsync).toHaveBeenCalledTimes(1);
  });

  it('includes gcp.project_id in OTLP resource attributes and backs off cleanly on repeated 400 errors', async () => {
    const span: VoiceSpan = {
      traceId: '0123456789abcdef0123456789abcdef',
      spanId: '0123456789abcdef',
      parentSpanId: undefined,
      kind: 'llm_ttft',
      startTimeMs: 1_797_688_646_472,
      endTimeMs: 1_797_688_647_100,
      durationMs: 628,
      durationClamped: false,
      status: 'ok',
      attributes: { persona: 'ferni' },
    };
    const payload = serializeOtlpTracePayload(
      [{ span, sampledReason: 'baseline' }],
      'ferni-agent',
      'johnb-2025'
    );
    const attrs = payload.resourceSpans[0]?.resource.attributes ?? [];
    expect(attrs).toContainEqual({ key: 'gcp.project_id', value: { stringValue: 'johnb-2025' } });
    expect(payload.resourceSpans[0]?.scopeSpans[0]?.spans[0]?.startTimeUnixNano).toBe(
      '1797688646472000000'
    );

    const fetchMock = vi.fn(async () => new Response('invalid resource', { status: 400 }));
    const exporter = new OtlpTraceExporter({
      env: { VOICE_DISTRIBUTED_TRACING: 'on', GOOGLE_CLOUD_PROJECT: 'johnb-2025' },
      sampleRate: 1,
      fetchImpl: fetchMock,
      getAuthToken: async () => 'tok',
    });
    for (let i = 0; i < 4; i++) {
      exporter.enqueue(span);
      await exporter.flush();
    }
    // 4th flush skipped by client-error backoff after 3 consecutive 400s
    expect(fetchMock).toHaveBeenCalledTimes(3);
    await exporter.shutdown();
  });
});
