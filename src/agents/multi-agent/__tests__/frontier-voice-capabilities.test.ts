import { copyFileSync, existsSync, mkdtempSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { AudioFrame } from '@livekit/rtc-node';
import { describe, expect, it, vi } from 'vitest';
import {
  AudioDirectTurnBuffer,
  encodePcm16ToWav,
  shouldAttachAudioToTurn,
} from '../audio-direct-turn.js';
import type { DuplexAudioControllerOptions } from '../duplex-audio-output.js';
import { createHumanAudioPlane } from '../human-audio-plane.js';
import type {
  NativePerceptionBindings,
  NativeVapEngineCtor,
} from '../../../speech/turn-taking/index.js';
import { scoreTemporalPhysics } from '../../../../scripts/voice-eval/temporal-physics.mjs';

const require = createRequire(import.meta.url);

function loadBuiltNativeAddon(dylibPath: string): Record<string, unknown> | null {
  if (!existsSync(dylibPath)) return null;
  const dir = mkdtempSync(join(tmpdir(), 'ferni-frontier-test-'));
  const nodePath = join(dir, 'addon.node');
  copyFileSync(dylibPath, nodePath);
  return require(nodePath) as Record<string, unknown>;
}

const AUDIO_DYLIB = resolve(process.cwd(), 'apps/rust-audio/target/debug/libferni_audio.dylib');
const PERF_DYLIB = resolve(process.cwd(), 'apps/rust-perf/target/debug/libferni_perf.dylib');

describe('frontier capability #1: AirPods 6-DOF head-motion steering', () => {
  it('turned_away head yaw triggers side_talk in overlap-arbiter and holds the floor', () => {
    const plane = createHumanAudioPlane({
      env: { AIRPODS_HEAD_MOTION: 'on' },
    });
    if (!plane) throw new Error('expected plane');

    plane.ingestClientTelemetry({
      type: 'client_audio_telemetry',
      audioRoute: 'airpods',
      headGesture: 'turned_away',
      headYawDeg: 52,
    });

    const decision = plane.arbitrateOverlap({
      transcript: 'pass me the water please',
      agentSpokenText: 'So looking at your schedule tomorrow...',
      overlapDurationMs: 600,
    });
    expect(decision.classification).toBe('side_talk');
    expect(decision.action).toBe('hold_floor');
    expect(decision.shouldInterrupt).toBe(false);
  });

  it('tilt_thinking head gesture adds thinking-pause grace to end-of-turn', () => {
    const plane = createHumanAudioPlane({
      env: { AIRPODS_HEAD_MOTION: 'on' },
    });
    if (!plane) throw new Error('expected plane');

    const baseline = plane.evaluateEndOfTurn({ textEotProb: 0.7 });
    plane.ingestClientTelemetry({
      type: 'client_audio_telemetry',
      audioRoute: 'airpods',
      headGesture: 'tilt_thinking',
      headYawDeg: 5,
    });
    const tilted = plane.evaluateEndOfTurn({ textEotProb: 0.7 });
    expect(tilted.recommendedWaitMs).toBeGreaterThanOrEqual(baseline.recommendedWaitMs + 550);
  });
});

describe('frontier capability #2: Audio-Direct Gemini turn input & TurnBench temporal physics', () => {
  it('selectively attaches valid 16 kHz WAV inlineData on tone-ambiguous and high-affect turns', () => {
    expect(
      shouldAttachAudioToTurn({ transcript: 'What time is my 3pm meeting?' }).shouldAttach
    ).toBe(false);
    expect(shouldAttachAudioToTurn({ transcript: "I'm fine." })).toEqual({
      shouldAttach: true,
      reason: 'tone_ambiguous_short_reply',
    });
    expect(
      shouldAttachAudioToTurn({ transcript: 'Sounds great', voiceMismatch: true }).shouldAttach
    ).toBe(true);

    const buf = new AudioDirectTurnBuffer({ sampleRate: 16_000, maxDurationMs: 2_000 });
    const samples = new Int16Array(8_000).fill(1200); // 500 ms
    buf.pushSamples(samples);
    const wav = encodePcm16ToWav(samples, 16_000);
    expect(String.fromCharCode(wav[0] ?? 0, wav[1] ?? 0, wav[2] ?? 0, wav[3] ?? 0)).toBe('RIFF');
    expect(wav.byteLength).toBe(44 + samples.length * 2);

    const part = buf.maybeBuildGeminiAudioPart({ transcript: "I'm fine" });
    expect(part).not.toBeNull();
    expect(part?.inlineData.mimeType).toBe('audio/wav');
    expect(part?.durationMs).toBe(500);
    expect(Buffer.from(part?.inlineData.data ?? '', 'base64').byteLength).toBe(wav.byteLength);
  });

  it('scores human-cadence full-duplex calls significantly higher than robotic half-duplex calls', () => {
    const humanLike = scoreTemporalPhysics({
      turnTransitionGapsMs: [180, 210, 160, 240, 195],
      bargeInYieldLatenciesMs: [95, 115, 130],
      backchannelOverlaps: [{ survived: true }, { survived: true }, { survived: true }],
      interruptedReplies: [{ unspokenTailReferenced: false }, { unspokenTailReferenced: false }],
      entrainmentSamples: [
        { callerPace: 3.2, agentPace: 3.6, callerEnergyDb: -34, agentGainDb: -3.2 },
        { callerPace: 4.1, agentPace: 4.1, callerEnergyDb: -24, agentGainDb: 0.0 },
        { callerPace: 5.2, agentPace: 4.6, callerEnergyDb: -16, agentGainDb: 1.8 },
      ],
    });
    const robotic = scoreTemporalPhysics({
      turnTransitionGapsMs: [-150, 1100, 950, -80, 1300],
      bargeInYieldLatenciesMs: [620, 780],
      backchannelOverlaps: [{ survived: false }, { survived: false }, { survived: true }],
      interruptedReplies: [{ unspokenTailReferenced: true }, { unspokenTailReferenced: true }],
      entrainmentSamples: [
        { callerPace: 3.2, agentPace: 4.4, callerEnergyDb: -34, agentGainDb: 0 },
        { callerPace: 4.2, agentPace: 4.4, callerEnergyDb: -24, agentGainDb: 0 },
        { callerPace: 5.2, agentPace: 4.4, callerEnergyDb: -16, agentGainDb: 0 },
      ],
    });

    expect(humanLike.compositeScore ?? 0).toBeGreaterThanOrEqual(92);
    expect(robotic.compositeScore ?? 100).toBeLessThan(35);
    expect(humanLike.boundaryTruthfulness.unheardHallucinationRate).toBe(0);
    expect(humanLike.duplexBargeIn.backchannelSurvivalRate).toBe(1);
  });
});

describe('frontier capability #3: real compiled 50 Hz Rust VAP + AirPods head-shake ducking', () => {
  const audioNative = loadBuiltNativeAddon(AUDIO_DYLIB);
  const perfNative = loadBuiltNativeAddon(PERF_DYLIB);

  it.skipIf(!audioNative || !perfNative)(
    'runs live Rust NativeVapEngine + head-shake duplex ducking + audio-direct WAV capture',
    async () => {
      if (!audioNative || !perfNative) return;
      const onSpeculative = vi.fn();
      const plane = createHumanAudioPlane({
        env: {
          RUST_SUBBAND_AEC: 'on',
          DUPLEX_AUDIO_MIXER: 'on',
          RUST_ACOUSTIC_EOT: 'on',
          RUST_VAP_PROJECTION: 'on',
          AIRPODS_HEAD_MOTION: 'on',
          AUDIO_DIRECT_TURN: 'on',
        },
        perceptionOptions: {
          bindings: {
            NativeSessionAudioPipeline:
              audioNative.NativeSessionAudioPipeline as NativePerceptionBindings['NativeSessionAudioPipeline'],
            NativeSpeakerVerifier:
              perfNative.NativeSpeakerVerifier as NativePerceptionBindings['NativeSpeakerVerifier'],
            NativeAcousticEot:
              perfNative.NativeAcousticEot as NativePerceptionBindings['NativeAcousticEot'],
          },
        },
        vapOptions: {
          ctor: perfNative.NativeVapEngine as NativeVapEngineCtor,
          speculativeThreshold: 0.55,
        },
        mixerOptions: {
          ctor: audioNative.NativeDuplexMixer as DuplexAudioControllerOptions['ctor'],
          roomAirEnabled: false,
          rampMs: 40,
        },
        onSpeculativeTurnShift: onSpeculative,
      });

      if (!plane || !plane.mixer || !plane.vap) throw new Error('expected full frontier plane');
      expect(plane.vap.isNativeActive).toBe(true);

      // 1. AirPods silent head-shake while Ferni speaks -> smoothly ducks DuplexMixer (-8 dB)
      plane.mixer.beginReply();
      plane.mixer.pushSpeechFrame(
        new AudioFrame(new Int16Array(12_000).fill(14_000), 24_000, 1, 12_000)
      );
      plane.ingestClientTelemetry({
        type: 'client_audio_telemetry',
        audioRoute: 'airpods',
        headGesture: 'shake',
        headYawDeg: 14,
      });
      await plane.renderNextOutputTick();
      const duckedTick = await plane.renderNextOutputTick();
      expect(duckedTick?.overlapState).toBe('uncertain_overlap');
      expect(duckedTick?.speechGain).toBeLessThan(0.5);

      // 2. Caller speaks with falling declarative pitch -> 50 Hz Rust VAP triggers speculative shift
      //    AND AudioDirectTurnBuffer captures echo-cleaned WAV ready for Gemini Flash!
      plane.ingestClientTelemetry({
        type: 'client_audio_telemetry',
        audioRoute: 'airpods',
        headGesture: 'neutral',
        headYawDeg: 0,
      });
      let phase = 0;
      for (let step = 0; step < 30; step++) {
        const freq = 230 - step * 3.2;
        const buf = new Int16Array(320);
        for (let i = 0; i < 320; i++) {
          phase += (2 * Math.PI * freq) / 16_000;
          buf[i] = Math.round(Math.sin(phase) * (0.32 - step * 0.006) * 32767);
        }
        plane.ingestMicFrame(new AudioFrame(buf, 16_000, 1, 320), (step + 1) * 20, 0);
      }
      expect(onSpeculative).toHaveBeenCalled();

      const geminiPart = plane.maybeBuildGeminiAudioPart({ transcript: "I'm fine" });
      expect(geminiPart).not.toBeNull();
      expect(geminiPart?.durationMs).toBeGreaterThanOrEqual(500);
    }
  );
});
