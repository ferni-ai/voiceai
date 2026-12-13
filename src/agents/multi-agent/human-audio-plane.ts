/**
 * Unified Low-Level Human Audio Plane for a LiveKit Call Session.
 *
 * Connects all four Rust + LiveKit low-level subsystems into one closed real-time loop,
 * strictly gated behind off-by-default flags:
 * - `RUST_SUBBAND_AEC`: sub-band NLMS AEC + echo-cleaned mic frames
 * - `DUPLEX_AUDIO_MIXER`: tight-paced 4-layer mixer + duck-then-yield barge-in physics
 * - `RUST_ACOUSTIC_EOT`: single-hop perception + live speaker verification + acoustic EOT
 * - `VOCAL_ENTRAINMENT`: closed-loop loudness/pace/warmth entrainment + client route/RTT tuning
 *
 * When all four flags are off, `createHumanAudioPlane()` returns `null` (zero overhead).
 *
 * @module agents/multi-agent/human-audio-plane
 */

import type { AudioFrame } from '@livekit/rtc-node';
import type { Env } from '../../config/env-flag.js';
import {
  RustHumanPerceptionSession,
  rustAcousticEotOn,
  type AcousticEotEvaluation,
  type HumanPerceptionOptions,
  type OverlapArbiterDecision,
  type OverlapSignal,
  type PerceptionFrameReport,
} from '../../speech/turn-taking/index.js';
import {
  ClientAudioTelemetryCoordinator,
  vocalEntrainmentOn,
  type AudioRouteTuning,
} from '../realtime/client-audio-telemetry.js';
import {
  DuplexAudioController,
  duplexAudioMixerOn,
  personaStereoPan,
  type DuplexAudioControllerOptions,
  type DuplexMixTick,
  type DuplexOverlapState,
} from './duplex-audio-output.js';
import { RustSubbandAecBridge, rustSubbandAecOn } from './self-voice-gate/rust-aec-bridge.js';

export interface HumanAudioPlaneFlags {
  readonly rustSubbandAec: boolean;
  readonly duplexAudioMixer: boolean;
  readonly rustAcousticEot: boolean;
  readonly vocalEntrainment: boolean;
}

export function resolveHumanAudioPlaneFlags(env: Env = process.env): HumanAudioPlaneFlags {
  return {
    rustSubbandAec: rustSubbandAecOn(env),
    duplexAudioMixer: duplexAudioMixerOn(env),
    rustAcousticEot: rustAcousticEotOn(env),
    vocalEntrainment: vocalEntrainmentOn(env),
  };
}

export interface HumanAudioPlaneOptions {
  readonly env?: Env;
  readonly sessionId?: string;
  readonly isSip?: boolean;
  readonly personaIndex?: number;
  readonly totalPersonas?: number;
  readonly onInterruptDelivered?: (deliveredSpeechMs: number) => void;
  readonly onFrameMixed?: (frame: AudioFrame) => void | Promise<void>;
  readonly perceptionOptions?: HumanPerceptionOptions;
  readonly mixerOptions?: Omit<
    DuplexAudioControllerOptions,
    'onInterruptDelivered' | 'onFrameMixed'
  >;
}

export interface HumanAudioPlane {
  readonly flags: HumanAudioPlaneFlags;
  readonly perception: RustHumanPerceptionSession | null;
  readonly aec: RustSubbandAecBridge | null;
  readonly mixer: DuplexAudioController | null;
  readonly telemetry: ClientAudioTelemetryCoordinator;
  /** Feed an inbound 16 kHz mic frame through AEC + single-hop perception + entrainment. */
  ingestMicFrame: (
    frame: AudioFrame,
    timestampMs: number
  ) => {
    readonly cleanedFrame: AudioFrame;
    readonly report: PerceptionFrameReport | null;
    readonly pGenuine: number;
    readonly isDoubleTalk: boolean;
    readonly wouldSuppress: boolean;
  };
  /** Feed an outbound reference frame (from LiveKit AudioSource) into AEC. */
  pushReferenceFrame: (frame: AudioFrame) => void;
  /** Handle a LiveKit Data Channel JSON payload for client route & WebRTC telemetry. */
  ingestClientTelemetry: (payload: unknown) => AudioRouteTuning | null;
  /** Classify concurrent speech and automatically drive duck-then-yield mixer physics. */
  arbitrateOverlap: (signal: OverlapSignal) => OverlapArbiterDecision;
  /** Set explicit overlap state on the duplex mixer. */
  setOverlapState: (state: DuplexOverlapState) => void;
  /** Evaluate acoustic + inhale + WebRTC-RTT end-of-turn finality. */
  evaluateEndOfTurn: (opts?: {
    textEotProb?: number;
    trailingPcm?: Float32Array;
  }) => AcousticEotEvaluation;
  /** Render the next tightly paced 20 ms mixed outbound frame. */
  renderNextOutputTick: () => Promise<DuplexMixTick | null>;
}

function frameToInt16(frame: AudioFrame): Int16Array {
  return new Int16Array(
    frame.data.buffer,
    frame.data.byteOffset,
    Math.floor(frame.data.byteLength / 2)
  );
}

function anyPlaneFlagEnabled(flags: HumanAudioPlaneFlags): boolean {
  return (
    flags.rustSubbandAec ||
    flags.duplexAudioMixer ||
    flags.rustAcousticEot ||
    flags.vocalEntrainment
  );
}

interface IngestedMicResult {
  readonly cleanedFrame: AudioFrame;
  readonly report: PerceptionFrameReport | null;
  readonly pGenuine: number;
  readonly isDoubleTalk: boolean;
  readonly wouldSuppress: boolean;
}

function processMicWithPerception(
  perception: RustHumanPerceptionSession,
  mixer: DuplexAudioController | null,
  vocalEntrainment: boolean,
  frame: AudioFrame,
  timestampMs: number
): IngestedMicResult {
  const pcm = frameToInt16(frame);
  const report = perception.processMicFrame(pcm, timestampMs);
  const cleanedFrame =
    report.cleanedPcm !== pcm
      ? new (frame.constructor as typeof AudioFrame)(
          report.cleanedPcm,
          frame.sampleRate,
          1,
          report.cleanedPcm.length
        )
      : frame;
  if (mixer) {
    const rms = report.wouldSuppress
      ? 0
      : Math.min(1, Math.pow(10, report.entrainment.callerEnergyDb / 20));
    mixer.setCallerActivity(rms);
    if (vocalEntrainment) mixer.setEntrainmentGainDb(report.entrainment.gainTrimDb);
  }
  return {
    cleanedFrame,
    report,
    pGenuine: report.pGenuine,
    isDoubleTalk: report.isDoubleTalk,
    wouldSuppress: report.wouldSuppress,
  };
}

function fallbackEot(
  textEotProb: number | undefined,
  isSip: boolean | undefined,
  netBonusMs: number
): AcousticEotEvaluation {
  const prob = textEotProb ?? 0.5;
  const threshold = isSip ? 0.65 : 0.58;
  return {
    probability: prob,
    threshold,
    endTurn: prob >= threshold,
    recommendedWaitMs: 350 + netBonusMs,
    source: 'fallback',
    reason: 'perception_disabled',
  };
}

function buildMixer(
  options: HumanAudioPlaneOptions,
  perception: RustHumanPerceptionSession | null,
  aec: RustSubbandAecBridge | null
): DuplexAudioController {
  const totalPersonas = options.totalPersonas ?? 1;
  const channels: 1 | 2 = options.mixerOptions?.channels ?? (totalPersonas > 1 ? 2 : 1);
  const mixer = new DuplexAudioController({
    ...options.mixerOptions,
    channels,
    onInterruptDelivered: options.onInterruptDelivered,
    onFrameMixed: async (frame) => {
      perception?.pushReferenceAudio(frameToInt16(frame), frame.sampleRate);
      aec?.pushReferenceFrame(frame);
      await options.onFrameMixed?.(frame);
    },
  });
  if (channels === 2) {
    mixer.setStereoPan(personaStereoPan(options.personaIndex ?? 0, totalPersonas));
  }
  return mixer;
}

interface MicDispatchDeps {
  readonly perception: RustHumanPerceptionSession | null;
  readonly aec: RustSubbandAecBridge | null;
  readonly mixer: DuplexAudioController | null;
  readonly vocalEntrainment: boolean;
}

function dispatchMicFrame(
  deps: MicDispatchDeps,
  frame: AudioFrame,
  timestampMs: number
): IngestedMicResult {
  if (deps.perception) {
    return processMicWithPerception(
      deps.perception,
      deps.mixer,
      deps.vocalEntrainment,
      frame,
      timestampMs
    );
  }
  if (deps.aec) {
    const {
      frame: cleanedFrame,
      pGenuine,
      isDoubleTalk,
      wouldSuppress,
    } = deps.aec.processMicFrame(frame);
    return { cleanedFrame, report: null, pGenuine, isDoubleTalk, wouldSuppress };
  }
  return {
    cleanedFrame: frame,
    report: null,
    pGenuine: 1,
    isDoubleTalk: false,
    wouldSuppress: false,
  };
}

/**
 * Create a unified low-level human-audio plane for a session, or `null` if all flags are off.
 */
export function createHumanAudioPlane(
  options: HumanAudioPlaneOptions = {}
): HumanAudioPlane | null {
  const flags = resolveHumanAudioPlaneFlags(options.env);
  if (!anyPlaneFlagEnabled(flags)) return null;

  const perception =
    flags.rustAcousticEot || flags.vocalEntrainment
      ? new RustHumanPerceptionSession({
          ...options.perceptionOptions,
          aecEnabled: flags.rustSubbandAec,
        })
      : null;
  const aec = flags.rustSubbandAec && !perception ? new RustSubbandAecBridge() : null;
  const mixer = flags.duplexAudioMixer ? buildMixer(options, perception, aec) : null;
  const telemetry = new ClientAudioTelemetryCoordinator({
    setAecAggression: (aggression) => {
      perception?.setAecAggression(aggression);
      aec?.setAggression(aggression);
    },
  });

  return {
    flags,
    perception,
    aec,
    mixer,
    telemetry,
    ingestMicFrame: (frame, timestampMs) =>
      dispatchMicFrame(
        { perception, aec, mixer, vocalEntrainment: flags.vocalEntrainment },
        frame,
        timestampMs
      ),
    pushReferenceFrame(frame: AudioFrame) {
      perception?.pushReferenceAudio(frameToInt16(frame), frame.sampleRate);
      aec?.pushReferenceFrame(frame);
    },
    ingestClientTelemetry: (payload: unknown) => telemetry.ingestDataPayload(payload),
    arbitrateOverlap(signal: OverlapSignal): OverlapArbiterDecision {
      const decision = perception
        ? perception.classifyLiveOverlap(signal)
        : new RustHumanPerceptionSession({ bindings: {} }).classifyLiveOverlap(signal);
      mixer?.setOverlapState(decision.shouldInterrupt ? 'confirmed_interrupt' : 'clear');
      return decision;
    },
    setOverlapState: (state: DuplexOverlapState) => mixer?.setOverlapState(state),
    evaluateEndOfTurn(opts = {}) {
      const tuning = telemetry.getCurrentTuning();
      if (!perception) {
        return fallbackEot(opts.textEotProb, options.isSip, tuning.networkEndpointingBonusMs);
      }
      return perception.evaluateEndOfTurn({
        textEotProb: opts.textEotProb,
        trailingPcm: opts.trailingPcm,
        webrtcRttMs: tuning.webrtcRttMs,
        webrtcJitterMs: tuning.jitterMs,
        isSip: options.isSip,
      });
    },
    renderNextOutputTick: async () => (mixer ? mixer.renderNextTick() : null),
  };
}
