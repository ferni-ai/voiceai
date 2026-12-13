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
  RustVapProjectionSession,
  rustAcousticEotOn,
  rustVapProjectionOn,
  type AcousticEotEvaluation,
  type HumanPerceptionOptions,
  type OverlapArbiterDecision,
  type OverlapSignal,
  type PerceptionFrameReport,
  type VapProjectionOptions,
  type VapProjectionReport,
} from '../../speech/turn-taking/index.js';
import {
  ClientAudioTelemetryCoordinator,
  airpodsHeadMotionOn,
  vocalEntrainmentOn,
  type AudioRouteTuning,
} from '../realtime/client-audio-telemetry.js';
import {
  AudioDirectTurnBuffer,
  audioDirectTurnOn,
  type AudioDirectTriggerInput,
  type GeminiInlineAudioPart,
} from './audio-direct-turn.js';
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
  readonly airpodsHeadMotion: boolean;
  readonly audioDirectTurn: boolean;
  readonly rustVapProjection: boolean;
}

export function resolveHumanAudioPlaneFlags(env: Env = process.env): HumanAudioPlaneFlags {
  return {
    rustSubbandAec: rustSubbandAecOn(env),
    duplexAudioMixer: duplexAudioMixerOn(env),
    rustAcousticEot: rustAcousticEotOn(env),
    vocalEntrainment: vocalEntrainmentOn(env),
    airpodsHeadMotion: airpodsHeadMotionOn(env),
    audioDirectTurn: audioDirectTurnOn(env),
    rustVapProjection: rustVapProjectionOn(env),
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
  readonly onSpeculativeTurnShift?: (projection: VapProjectionReport) => void;
  readonly onBackchannelWindow?: (projection: VapProjectionReport) => void;
  readonly perceptionOptions?: HumanPerceptionOptions;
  readonly vapOptions?: VapProjectionOptions;
  readonly mixerOptions?: Omit<
    DuplexAudioControllerOptions,
    'onInterruptDelivered' | 'onFrameMixed'
  >;
}

export interface HumanAudioPlane {
  readonly flags: HumanAudioPlaneFlags;
  readonly perception: RustHumanPerceptionSession | null;
  readonly vap: RustVapProjectionSession | null;
  readonly audioDirect: AudioDirectTurnBuffer | null;
  readonly aec: RustSubbandAecBridge | null;
  readonly mixer: DuplexAudioController | null;
  readonly telemetry: ClientAudioTelemetryCoordinator;
  /** Feed an inbound 16 kHz mic frame through AEC + single-hop perception + VAP + entrainment. */
  ingestMicFrame: (
    frame: AudioFrame,
    timestampMs: number,
    agentActivity?: number
  ) => {
    readonly cleanedFrame: AudioFrame;
    readonly report: PerceptionFrameReport | null;
    readonly vapProjection: VapProjectionReport | null;
    readonly pGenuine: number;
    readonly isDoubleTalk: boolean;
    readonly wouldSuppress: boolean;
  };
  /** Build a Gemini Flash inline WAV part if AUDIO_DIRECT_TURN triggers for this turn. */
  maybeBuildGeminiAudioPart: (input: AudioDirectTriggerInput) => GeminiInlineAudioPart | null;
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
    flags.vocalEntrainment ||
    flags.airpodsHeadMotion ||
    flags.audioDirectTurn ||
    flags.rustVapProjection
  );
}

interface IngestedMicResult {
  readonly cleanedFrame: AudioFrame;
  readonly report: PerceptionFrameReport | null;
  readonly vapProjection: VapProjectionReport | null;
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
    vapProjection: null,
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
  readonly vap: RustVapProjectionSession | null;
  readonly audioDirect: AudioDirectTurnBuffer | null;
  readonly aec: RustSubbandAecBridge | null;
  readonly mixer: DuplexAudioController | null;
  readonly telemetry: ClientAudioTelemetryCoordinator;
  readonly flags: HumanAudioPlaneFlags;
  readonly onSpeculativeTurnShift?: (p: VapProjectionReport) => void;
  readonly onBackchannelWindow?: (p: VapProjectionReport) => void;
}

function estimateCallerActivity(base: IngestedMicResult): number {
  if (base.wouldSuppress) return 0;
  if (base.report) return base.report.silenceMs <= 40 ? 0.85 : 0.05;
  return base.pGenuine > 0.5 ? 0.8 : 0.05;
}

function buildVapSignal(
  deps: MicDispatchDeps,
  base: IngestedMicResult,
  agentActivity: number
): Parameters<RustVapProjectionSession['step20ms']>[0] {
  const tuning = deps.telemetry.getCurrentTuning();
  const rep = base.report;
  const headOn = deps.flags.airpodsHeadMotion;
  return {
    callerActivity: estimateCallerActivity(base),
    agentActivity,
    terminalF0SlopeHzPerS: rep ? rep.terminalF0SlopeHzPerS : 0,
    energyTrendDbPerS: rep ? rep.energyTrendDbPerS : 0,
    finalSyllableLengthening: rep ? rep.finalSyllableLengthening : 1,
    hasTrailingInhale: rep ? rep.hasTrailingInhale : false,
    headGestureThinking: headOn && tuning.headGesture === 'tilt_thinking',
    headGestureShake: headOn && tuning.silentDisagreement,
  };
}

function stepVapIfEnabled(
  deps: MicDispatchDeps,
  base: IngestedMicResult,
  agentActivity: number
): VapProjectionReport | null {
  if (!deps.vap) return null;
  const proj = deps.vap.step20ms(buildVapSignal(deps, base, agentActivity));
  if (proj.speculativeTrigger) deps.onSpeculativeTurnShift?.(proj);
  if (proj.backchannelTrigger) deps.onBackchannelWindow?.(proj);
  return proj;
}

function dispatchMicFrame(
  deps: MicDispatchDeps,
  frame: AudioFrame,
  timestampMs: number,
  agentActivity: number
): IngestedMicResult {
  let base: IngestedMicResult;
  if (deps.perception) {
    base = processMicWithPerception(
      deps.perception,
      deps.mixer,
      deps.flags.vocalEntrainment,
      frame,
      timestampMs
    );
  } else if (deps.aec) {
    const {
      frame: cleanedFrame,
      pGenuine,
      isDoubleTalk,
      wouldSuppress,
    } = deps.aec.processMicFrame(frame);
    base = {
      cleanedFrame,
      report: null,
      vapProjection: null,
      pGenuine,
      isDoubleTalk,
      wouldSuppress,
    };
  } else {
    base = {
      cleanedFrame: frame,
      report: null,
      vapProjection: null,
      pGenuine: 1,
      isDoubleTalk: false,
      wouldSuppress: false,
    };
  }
  if (deps.audioDirect && !base.wouldSuppress) {
    deps.audioDirect.pushSamples(frameToInt16(base.cleanedFrame), base.report?.sceneEvent?.kind);
  }
  const vapProjection = stepVapIfEnabled(deps, base, agentActivity);
  return { ...base, vapProjection };
}

interface CoreComponents {
  readonly perception: RustHumanPerceptionSession | null;
  readonly vap: RustVapProjectionSession | null;
  readonly audioDirect: AudioDirectTurnBuffer | null;
  readonly aec: RustSubbandAecBridge | null;
  readonly mixer: DuplexAudioController | null;
  readonly telemetry: ClientAudioTelemetryCoordinator;
}

function createCoreComponents(
  options: HumanAudioPlaneOptions,
  flags: HumanAudioPlaneFlags
): CoreComponents {
  const perception =
    flags.rustAcousticEot || flags.vocalEntrainment || flags.rustVapProjection
      ? new RustHumanPerceptionSession({
          ...options.perceptionOptions,
          aecEnabled: flags.rustSubbandAec,
        })
      : null;
  const vap = flags.rustVapProjection ? new RustVapProjectionSession(options.vapOptions) : null;
  const audioDirect = flags.audioDirectTurn ? new AudioDirectTurnBuffer() : null;
  const aec = flags.rustSubbandAec && !perception ? new RustSubbandAecBridge() : null;
  const mixer = flags.duplexAudioMixer ? buildMixer(options, perception, aec) : null;
  const telemetry = new ClientAudioTelemetryCoordinator({
    setAecAggression: (aggression) => {
      perception?.setAecAggression(aggression);
      aec?.setAggression(aggression);
    },
    onTuningUpdated: (tuning) => {
      // AirPods silent head-shake while Ferni talks -> immediately duck politely (-8 dB)
      if (flags.airpodsHeadMotion && tuning.silentDisagreement) {
        mixer?.setOverlapState('uncertain_overlap');
      }
    },
  });
  return { perception, vap, audioDirect, aec, mixer, telemetry };
}

/**
 * Create a unified low-level human-audio plane for a session, or `null` if all flags are off.
 */
export function createHumanAudioPlane(
  options: HumanAudioPlaneOptions = {}
): HumanAudioPlane | null {
  const flags = resolveHumanAudioPlaneFlags(options.env);
  if (!anyPlaneFlagEnabled(flags)) return null;

  const { perception, vap, audioDirect, aec, mixer, telemetry } = createCoreComponents(
    options,
    flags
  );
  const micDeps: MicDispatchDeps = {
    perception,
    vap,
    audioDirect,
    aec,
    mixer,
    telemetry,
    flags,
    onSpeculativeTurnShift: options.onSpeculativeTurnShift,
    onBackchannelWindow: options.onBackchannelWindow,
  };

  return {
    flags,
    perception,
    vap,
    audioDirect,
    aec,
    mixer,
    telemetry,
    ingestMicFrame: (frame, timestampMs, agentActivity = 0) =>
      dispatchMicFrame(micDeps, frame, timestampMs, agentActivity),
    maybeBuildGeminiAudioPart: (input) => audioDirect?.maybeBuildGeminiAudioPart(input) ?? null,
    pushReferenceFrame(frame: AudioFrame) {
      perception?.pushReferenceAudio(frameToInt16(frame), frame.sampleRate);
      aec?.pushReferenceFrame(frame);
    },
    ingestClientTelemetry: (payload: unknown) => telemetry.ingestDataPayload(payload),
    arbitrateOverlap(signal: OverlapSignal): OverlapArbiterDecision {
      const tuning = telemetry.getCurrentTuning();
      const enriched: OverlapSignal =
        flags.airpodsHeadMotion &&
        tuning.spatialAngleDeg > 0 &&
        signal.spatialAngleDeg === undefined
          ? { ...signal, spatialAngleDeg: tuning.spatialAngleDeg }
          : signal;
      const decision = perception
        ? perception.classifyLiveOverlap(enriched)
        : new RustHumanPerceptionSession({ bindings: {} }).classifyLiveOverlap(enriched);
      mixer?.setOverlapState(decision.shouldInterrupt ? 'confirmed_interrupt' : 'clear');
      return decision;
    },
    setOverlapState: (state: DuplexOverlapState) => mixer?.setOverlapState(state),
    evaluateEndOfTurn(opts = {}) {
      const tuning = telemetry.getCurrentTuning();
      const headHoldMs = flags.airpodsHeadMotion ? tuning.thinkingHoldBonusMs : 0;
      if (!perception) {
        return fallbackEot(
          opts.textEotProb,
          options.isSip,
          tuning.networkEndpointingBonusMs + headHoldMs
        );
      }
      const res = perception.evaluateEndOfTurn({
        textEotProb: opts.textEotProb,
        trailingPcm: opts.trailingPcm,
        webrtcRttMs: tuning.webrtcRttMs,
        webrtcJitterMs: tuning.jitterMs,
        isSip: options.isSip,
      });
      return headHoldMs > 0
        ? { ...res, endTurn: false, recommendedWaitMs: res.recommendedWaitMs + headHoldMs }
        : res;
    },
    renderNextOutputTick: async () => (mixer ? mixer.renderNextTick() : null),
  };
}
