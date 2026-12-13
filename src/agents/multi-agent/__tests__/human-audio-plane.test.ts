import { existsSync, copyFileSync, mkdtempSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { AudioFrame } from '@livekit/rtc-node';
import { describe, expect, it, vi } from 'vitest';
import {
  CLIENT_AUDIO_TELEMETRY_TOPIC,
  ClientAudioTelemetryCoordinator,
  attachClientAudioTelemetryReceiver,
  computeRouteTuning,
  parseClientAudioTelemetry,
  type DataChannelRoomLike,
} from '../../realtime/client-audio-telemetry.js';
import {
  DuplexAudioController,
  personaStereoPan,
  type DuplexAudioControllerOptions,
} from '../duplex-audio-output.js';
import { createHumanAudioPlane } from '../human-audio-plane.js';
import { RustSubbandAecBridge } from '../self-voice-gate/rust-aec-bridge.js';
import {
  createDeliveredBoundaryLedger,
  RustHumanPerceptionSession,
  type NativePerceptionBindings,
} from '../../../speech/turn-taking/index.js';

const require = createRequire(import.meta.url);

function loadBuiltNativeAddon(dylibPath: string): Record<string, unknown> | null {
  if (!existsSync(dylibPath)) return null;
  // Node requires `.node` extension for dlopen; copy compiled dylib into temp `.node`
  const dir = mkdtempSync(join(tmpdir(), 'ferni-native-test-'));
  const nodePath = join(dir, 'addon.node');
  copyFileSync(dylibPath, nodePath);
  return require(nodePath) as Record<string, unknown>;
}

const AUDIO_DYLIB = resolve(process.cwd(), 'apps/rust-audio/target/debug/libferni_audio.dylib');
const PERF_DYLIB = resolve(process.cwd(), 'apps/rust-perf/target/debug/libferni_perf.dylib');

describe('low-level human audio plane', () => {
  it('returns null when all four flags are off (zero overhead default)', () => {
    expect(createHumanAudioPlane({ env: {} })).toBeNull();
  });

  it('computes route-specific AEC aggression and cellular RTT endpointing bonus', () => {
    const airpods = parseClientAudioTelemetry({
      type: 'client_audio_telemetry',
      audioRoute: 'airpods',
      osAecActive: true,
      webrtcRttMs: 35,
      jitterMs: 4,
    });
    if (!airpods) throw new Error('expected airpods telemetry');
    const airpodsTuning = computeRouteTuning(airpods);
    expect(airpodsTuning.aecAggression).toBeLessThan(0.65);
    expect(airpodsTuning.bargeInMinSpeechMs).toBe(150);
    expect(airpodsTuning.networkEndpointingBonusMs).toBe(0);

    const car = parseClientAudioTelemetry({
      type: 'client_audio_telemetry',
      audioRoute: 'car_bluetooth',
      osAecActive: false,
      webrtcRttMs: 380,
      jitterMs: 55,
      packetLossPct: 4,
    });
    if (!car) throw new Error('expected car telemetry');
    const carTuning = computeRouteTuning(car);
    expect(carTuning.aecAggression).toBeGreaterThanOrEqual(1.35);
    expect(carTuning.bargeInMinSpeechMs).toBeGreaterThanOrEqual(450);
    expect(carTuning.networkEndpointingBonusMs).toBeGreaterThan(200);
  });

  it('propagates client route telemetry into AEC aggression callback', () => {
    const setAggression = vi.fn();
    const coord = new ClientAudioTelemetryCoordinator({ setAecAggression: setAggression });
    expect(coord.ingestDataPayload({ type: 'unrelated' })).toBeNull();
    const tuning = coord.ingestDataPayload({
      type: 'client_audio_telemetry',
      audioRoute: 'speakerphone',
      osAecActive: false,
      webrtcRttMs: 260,
    });
    expect(tuning?.route).toBe('speakerphone');
    expect(setAggression).toHaveBeenCalledWith(1.45);
  });

  it('receives lossy ferni.audio_telemetry packets on LiveKit room dataReceived and detaches cleanly', () => {
    type Listener = Parameters<DataChannelRoomLike['on']>[1];
    const listeners = new Set<Listener>();
    const fakeRoom: DataChannelRoomLike = {
      on: (_ev, fn) => void listeners.add(fn),
      off: (_ev, fn) => void listeners.delete(fn),
    };

    const setAggression = vi.fn();
    const coord = new ClientAudioTelemetryCoordinator({ setAecAggression: setAggression });
    const detach = attachClientAudioTelemetryReceiver(fakeRoom, (payload) => {
      coord.ingestDataPayload(payload);
    });

    const packet = new TextEncoder().encode(
      JSON.stringify({
        type: 'client_audio_telemetry',
        audioRoute: 'airpods',
        osAecActive: true,
        webrtcRttMs: 40,
      })
    );
    // Unrelated topic is ignored
    for (const fn of listeners) fn(packet, {}, 1, 'other.topic');
    expect(setAggression).not.toHaveBeenCalled();

    // Matching topic updates AEC aggression immediately
    for (const fn of listeners) fn(packet, {}, 1, CLIENT_AUDIO_TELEMETRY_TOPIC);
    expect(setAggression).toHaveBeenCalledWith(0.55);

    detach();
    expect(listeners.size).toBe(0);
  });

  it('computes gentle symmetric stereo pan angles for multi-persona calls', () => {
    expect(personaStereoPan(0, 1)).toBe(0);
    expect(personaStereoPan(0, 2)).toBe(-0.35);
    expect(personaStereoPan(1, 2)).toBe(0.35);
    expect(personaStereoPan(1, 3)).toBe(0);
  });

  it('fails open cleanly when native constructors are unavailable', () => {
    const bridge = new RustSubbandAecBridge({ ctor: null });
    expect(bridge.isActive).toBe(false);
    const frame = new AudioFrame(new Int16Array(320), 16_000, 1, 320);
    const out = bridge.processMicFrame(frame);
    expect(out.usingRustAec).toBe(false);
    expect(out.pGenuine).toBe(1);
    expect(out.wouldSuppress).toBe(false);
  });

  it('routes secondary speaker detection into overlap-arbiter to hold floor on side-talk', () => {
    const mockBindings: NativePerceptionBindings = {
      NativeSessionAudioPipeline: class {
        pushReference(): void {}
        setAecAggression(): void {}
        resetTurn(): void {}
        processMicFrame(samples: Int16Array) {
          return {
            cleanedPcm: samples,
            pGenuine: 0.92,
            echoReturnLossDb: 0,
            lagMs: null,
            isDoubleTalk: false,
            wouldSuppress: false,
            perception: {
              terminalF0SlopeHzPerS: -50,
              energyTrendDbPerS: -10,
              finalSyllableLengthening: 1.1,
              glottalCreakIndex: 0.1,
              hasTrailingInhale: false,
              silenceMs: 0,
              voicedMs: 400,
              micProximityScore: 0.7,
              noiseFloorDb: -60,
              sceneEvent: null,
            },
            entrainment: {
              tempoRatio: 1,
              gainTrimDb: 0,
              warmthShelfDb: 0,
              intimacyMode: false,
              callerEnergyDb: -24,
              callerSpeechRate: 4.2,
            },
          };
        }
      },
      NativeSpeakerVerifier: class {
        private calls = 0;
        enrollFrame(): boolean {
          this.calls += 1;
          return this.calls >= 1;
        }
        scoreFrame() {
          return {
            primarySpeakerScore: 0.31,
            isSecondarySpeaker: true,
            enrolled: true,
            enrolledMs: 2000,
            usingOnnx: false,
          };
        }
        reset(): void {}
      },
    };

    const perception = new RustHumanPerceptionSession({ bindings: mockBindings });
    // First 500 ms enrolls primary caller; second 500 ms scores secondary speaker
    perception.processMicFrame(new Int16Array(8000), 500);
    const rep = perception.processMicFrame(new Int16Array(8000), 1000);
    expect(rep.speakerEnrolled).toBe(true);
    expect(rep.isSecondarySpeaker).toBe(true);

    const decision = perception.classifyLiveOverlap({
      transcript: 'grab the keys from the table',
      agentSpokenText: 'So looking at your week ahead...',
      overlapDurationMs: 650,
    });
    expect(decision.classification).toBe('side_talk');
    expect(decision.action).toBe('hold_floor');
    expect(decision.shouldInterrupt).toBe(false);
  });
});

describe('real compiled Rust NAPI integration (@ferni/audio + @ferni/perf)', () => {
  const audioNative = loadBuiltNativeAddon(AUDIO_DYLIB);
  const perfNative = loadBuiltNativeAddon(PERF_DYLIB);

  it.skipIf(!audioNative || !perfNative)(
    'runs full Rust closed loop: DuplexMixer duck-then-yield -> DeliveredBoundaryLedger + SubbandAEC + SpeakerVerifier + AcousticEOT',
    async () => {
      if (!audioNative || !perfNative) return;
      const bindings: NativePerceptionBindings = {
        NativeSessionAudioPipeline:
          audioNative.NativeSessionAudioPipeline as NativePerceptionBindings['NativeSessionAudioPipeline'],
        NativeSpeakerVerifier:
          perfNative.NativeSpeakerVerifier as NativePerceptionBindings['NativeSpeakerVerifier'],
        NativeAcousticEot:
          perfNative.NativeAcousticEot as NativePerceptionBindings['NativeAcousticEot'],
      };

      const ledger = createDeliveredBoundaryLedger();
      ledger.beginReply('reply-1', 'Hello there friend how are you doing today');
      ledger.recordWordTimings('reply-1', [
        { word: 'Hello', startMs: 0, endMs: 40 },
        { word: 'there', startMs: 40, endMs: 80 },
        { word: 'friend', startMs: 80, endMs: 140 },
        { word: 'how', startMs: 140, endMs: 200 },
      ]);

      let truncatedToText = '';
      const plane = createHumanAudioPlane({
        env: {
          RUST_SUBBAND_AEC: 'on',
          DUPLEX_AUDIO_MIXER: 'on',
          RUST_ACOUSTIC_EOT: 'on',
          VOCAL_ENTRAINMENT: 'on',
        },
        perceptionOptions: { bindings, speakerEnrollMs: 500 },
        mixerOptions: {
          ctor: audioNative.NativeDuplexMixer as DuplexAudioControllerOptions['ctor'],
          roomAirEnabled: false,
          rampMs: 40,
        },
        onInterruptDelivered: (deliveredMs) => {
          const res = ledger.truncateAtPlayback('reply-1', deliveredMs);
          truncatedToText = res?.deliveredText ?? '';
        },
      });

      if (!plane || !plane.mixer || !plane.perception) {
        throw new Error('expected full human audio plane');
      }
      expect(plane.perception.isNativePipelineActive).toBe(true);
      expect(plane.perception.isSpeakerVerifierActive).toBe(true);
      expect(plane.perception.isAcousticEotActive).toBe(true);
      expect(plane.mixer.isNativeActive).toBe(true);

      // Push 500 ms of speech into Rust DuplexMixer
      plane.mixer.beginReply();
      const speechSamples = new Int16Array(12_000).fill(14_000);
      plane.mixer.pushSpeechFrame(new AudioFrame(speechSamples, 24_000, 1, 12_000));

      // Play 40 ms normal (2 x 20 ms ticks)
      const t1 = await plane.renderNextOutputTick();
      const t2 = await plane.renderNextOutputTick();
      expect(t1?.speechGain).toBeCloseTo(1, 2);
      expect(t2?.deliveredSpeechMs).toBeCloseTo(40, 0);

      // Uncertain overlap -> smoothly ducks without flushing speech
      plane.setOverlapState('uncertain_overlap');
      await plane.renderNextOutputTick();
      const ducked = await plane.renderNextOutputTick();
      expect(ducked?.speechGain).toBeLessThan(0.5);
      expect(ducked?.queuedSpeechMs).toBeGreaterThan(300);

      // Confirmed interrupt -> fades out cleanly & truncates DeliveredBoundaryLedger
      plane.setOverlapState('confirmed_interrupt');
      await plane.renderNextOutputTick();
      const faded = await plane.renderNextOutputTick();
      expect(faded?.interruptFadeComplete).toBe(true);
      expect(faded?.queuedSpeechMs).toBe(0);
      expect(truncatedToText).toContain('Hello');
      expect(truncatedToText).not.toContain('today');

      // Test live falling-pitch caller utterance -> Rust AcousticEOT decides endTurn
      let phase = 0;
      for (let step = 0; step < 18; step++) {
        const freq = 225 - step * 5;
        const buf = new Int16Array(320);
        for (let i = 0; i < 320; i++) {
          phase += (2 * Math.PI * freq) / 16_000;
          buf[i] = Math.round(Math.sin(phase) * 0.3 * 32767);
        }
        plane.ingestMicFrame(new AudioFrame(buf, 16_000, 1, 320), (step + 1) * 20);
      }
      // 300 ms trailing silence
      const silent = new AudioFrame(new Int16Array(320), 16_000, 1, 320);
      for (let step = 0; step < 15; step++) {
        plane.ingestMicFrame(silent, 400 + (step + 1) * 20);
      }

      const eot = plane.evaluateEndOfTurn();
      expect(eot.source).toBe('prosodic_acoustic_eot');
      expect(eot.endTurn).toBe(true);
      expect(eot.recommendedWaitMs).toBeLessThanOrEqual(320);

      // Cellular RTT spike -> automatically increases endpointing wait patience
      plane.ingestClientTelemetry({
        type: 'client_audio_telemetry',
        audioRoute: 'car_bluetooth',
        webrtcRttMs: 420,
        jitterMs: 60,
      });
      const laggyEot = plane.evaluateEndOfTurn();
      expect(laggyEot.recommendedWaitMs).toBeGreaterThan(eot.recommendedWaitMs + 150);
    }
  );
});
