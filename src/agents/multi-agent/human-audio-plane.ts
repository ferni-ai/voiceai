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
import {
  RustHumanPerceptionSession,
  RustVapProjectionSession,
  type OverlapArbiterDecision,
  type OverlapSignal,
  type VapProjectionReport,
} from '../../speech/turn-taking/index.js';
import { ClientAudioTelemetryCoordinator } from '../realtime/client-audio-telemetry.js';
import { AudioDirectTurnBuffer } from './audio-direct-turn.js';
import type { DuplexAudioController, DuplexOverlapState } from './duplex-audio-output.js';
import {
  anyPlaneFlagEnabled,
  buildPlaneMixer,
  evalPlaneEot,
  evalPlaneEotAsync,
  frameToInt16,
  resolveHumanAudioPlaneFlags,
  type HumanAudioPlane,
  type HumanAudioPlaneFlags,
  type HumanAudioPlaneOptions,
  type IngestedMicResult,
} from './human-audio-plane-helpers.js';
import { RustSubbandAecBridge } from './self-voice-gate/rust-aec-bridge.js';
import { createRustDirectMicLoop } from './rust-direct-webrtc-mic-loop.js';

export { type HumanAudioPlane, type HumanAudioPlaneOptions };

function processMicWithPerception(
  perception: RustHumanPerceptionSession,
  mixer: DuplexAudioController | null,
  vocalEntrainment: boolean,
  frame: AudioFrame,
  timestampMs: number
): IngestedMicResult {
  const pcm = frameToInt16(frame);
  const report = perception.processMicFrame(pcm, timestampMs, frame.sampleRate);
  const cleanedSr = perception.isNativePipelineActive ? 16_000 : frame.sampleRate;
  const cleanedFrame =
    report.cleanedPcm !== pcm
      ? new (frame.constructor as typeof AudioFrame)(
          report.cleanedPcm,
          cleanedSr,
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
  readonly forwardRustMicPcm?: (pcm: Int16Array, agentSpeaking: boolean) => void;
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
  if (deps.forwardRustMicPcm && !base.wouldSuppress) {
    deps.forwardRustMicPcm(frameToInt16(base.cleanedFrame), agentActivity > 0.5);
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
  const mixer = flags.duplexAudioMixer ? buildPlaneMixer(options, perception, aec) : null;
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
  const rustMicLoop = createRustDirectMicLoop({
    client: options.binaryMediaPlaneClient ?? null,
    onRustHardCut: () => {
      mixer?.setOverlapState('confirmed_interrupt');
      options.onRustHardCut?.();
    },
    env: options.env,
  });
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
    forwardRustMicPcm: rustMicLoop.isActive() ? rustMicLoop.forwardMicPcm : undefined,
  };
  const eotDeps = { perception, telemetry, flags, isSip: options.isSip };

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
    evaluateEndOfTurn: (opts = {}) => evalPlaneEot(eotDeps, opts),
    evaluateEndOfTurnAsync: async (opts = {}) => evalPlaneEotAsync(eotDeps, opts),
    renderNextOutputTick: async () => (mixer ? mixer.renderNextTick() : null),
  };
}
