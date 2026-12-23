/**
 * Types, flag resolution, and mixer/EOT helpers for `HumanAudioPlane`.
 *
 * @module agents/multi-agent/human-audio-plane-helpers
 */

import type { AudioFrame } from '@livekit/rtc-node';
import type { Env } from '../../config/env-flag.js';
import {
  rustAcousticEotOn,
  rustVapProjectionOn,
  type AcousticEotEvaluation,
  type HumanPerceptionOptions,
  type OverlapArbiterDecision,
  type OverlapSignal,
  type PerceptionFrameReport,
  type RustHumanPerceptionSession,
  type RustVapProjectionSession,
  type VapProjectionOptions,
  type VapProjectionReport,
} from '../../speech/turn-taking/index.js';
import {
  airpodsHeadMotionOn,
  vocalEntrainmentOn,
  type AudioRouteTuning,
  type ClientAudioTelemetryCoordinator,
} from '../realtime/client-audio-telemetry.js';
import {
  audioDirectTurnOn,
  type AudioDirectTriggerInput,
  type AudioDirectTurnBuffer,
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
import { rustSubbandAecOn, type RustSubbandAecBridge } from './self-voice-gate/rust-aec-bridge.js';
import type { BinaryMediaPlaneClient } from './rust-media-plane-binary.js';
import { rustDirectWebRtcMicLoopOn } from './rust-direct-webrtc-mic-loop.js';

export interface HumanAudioPlaneFlags {
  readonly rustSubbandAec: boolean;
  readonly duplexAudioMixer: boolean;
  readonly rustAcousticEot: boolean;
  readonly vocalEntrainment: boolean;
  readonly airpodsHeadMotion: boolean;
  readonly audioDirectTurn: boolean;
  readonly rustVapProjection: boolean;
  readonly rustDirectWebRtcMicLoop: boolean;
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
    rustDirectWebRtcMicLoop: rustDirectWebRtcMicLoopOn(env),
  };
}

export function anyPlaneFlagEnabled(flags: HumanAudioPlaneFlags): boolean {
  return (
    flags.rustSubbandAec ||
    flags.duplexAudioMixer ||
    flags.rustAcousticEot ||
    flags.vocalEntrainment ||
    flags.airpodsHeadMotion ||
    flags.audioDirectTurn ||
    flags.rustVapProjection ||
    flags.rustDirectWebRtcMicLoop
  );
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
  /**
   * The session's binary Rust media-plane client; null until its sidecar has started.
   * The sidecar starts after the plane is built, so the loop reads this per frame.
   */
  readonly getBinaryMediaPlaneClient?: () => Pick<BinaryMediaPlaneClient, 'pushMicPcm'> | null;
  readonly perceptionOptions?: HumanPerceptionOptions;
  readonly vapOptions?: VapProjectionOptions;
  readonly mixerOptions?: Omit<
    DuplexAudioControllerOptions,
    'onInterruptDelivered' | 'onFrameMixed'
  >;
}

export interface IngestedMicResult {
  readonly cleanedFrame: AudioFrame;
  readonly report: PerceptionFrameReport | null;
  readonly vapProjection: VapProjectionReport | null;
  readonly pGenuine: number;
  readonly isDoubleTalk: boolean;
  readonly wouldSuppress: boolean;
}

export interface HumanAudioPlane {
  readonly flags: HumanAudioPlaneFlags;
  readonly perception: RustHumanPerceptionSession | null;
  readonly vap: RustVapProjectionSession | null;
  readonly audioDirect: AudioDirectTurnBuffer | null;
  readonly aec: RustSubbandAecBridge | null;
  readonly mixer: DuplexAudioController | null;
  readonly telemetry: ClientAudioTelemetryCoordinator;
  ingestMicFrame: (
    frame: AudioFrame,
    timestampMs: number,
    agentActivity?: number
  ) => IngestedMicResult;
  maybeBuildGeminiAudioPart: (input: AudioDirectTriggerInput) => GeminiInlineAudioPart | null;
  pushReferenceFrame: (frame: AudioFrame) => void;
  ingestClientTelemetry: (payload: unknown) => AudioRouteTuning | null;
  arbitrateOverlap: (signal: OverlapSignal) => OverlapArbiterDecision;
  setOverlapState: (state: DuplexOverlapState) => void;
  evaluateEndOfTurn: (opts?: {
    textEotProb?: number;
    trailingPcm?: Float32Array;
  }) => AcousticEotEvaluation;
  evaluateEndOfTurnAsync: (opts?: {
    textEotProb?: number;
    trailingPcm?: Float32Array;
  }) => Promise<AcousticEotEvaluation>;
  renderNextOutputTick: () => Promise<DuplexMixTick | null>;
}

export function frameToInt16(frame: AudioFrame): Int16Array {
  return new Int16Array(
    frame.data.buffer,
    frame.data.byteOffset,
    Math.floor(frame.data.byteLength / 2)
  );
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

interface PlaneEotDeps {
  readonly perception: RustHumanPerceptionSession | null;
  readonly telemetry: ClientAudioTelemetryCoordinator;
  readonly flags: HumanAudioPlaneFlags;
  readonly isSip?: boolean;
}

export function evalPlaneEot(
  deps: PlaneEotDeps,
  opts: { textEotProb?: number; trailingPcm?: Float32Array } = {}
): AcousticEotEvaluation {
  const tuning = deps.telemetry.getCurrentTuning();
  const headHoldMs = deps.flags.airpodsHeadMotion ? tuning.thinkingHoldBonusMs : 0;
  if (!deps.perception) {
    return fallbackEot(opts.textEotProb, deps.isSip, tuning.networkEndpointingBonusMs + headHoldMs);
  }
  const res = deps.perception.evaluateEndOfTurn({
    textEotProb: opts.textEotProb,
    trailingPcm: opts.trailingPcm,
    webrtcRttMs: tuning.webrtcRttMs,
    webrtcJitterMs: tuning.jitterMs,
    isSip: deps.isSip,
  });
  return headHoldMs > 0
    ? { ...res, endTurn: false, recommendedWaitMs: res.recommendedWaitMs + headHoldMs }
    : res;
}

export async function evalPlaneEotAsync(
  deps: PlaneEotDeps,
  opts: { textEotProb?: number; trailingPcm?: Float32Array } = {}
): Promise<AcousticEotEvaluation> {
  const tuning = deps.telemetry.getCurrentTuning();
  const headHoldMs = deps.flags.airpodsHeadMotion ? tuning.thinkingHoldBonusMs : 0;
  if (!deps.perception) {
    return fallbackEot(opts.textEotProb, deps.isSip, tuning.networkEndpointingBonusMs + headHoldMs);
  }
  const res = await deps.perception.evaluateEndOfTurnAsync({
    textEotProb: opts.textEotProb,
    trailingPcm: opts.trailingPcm,
    webrtcRttMs: tuning.webrtcRttMs,
    webrtcJitterMs: tuning.jitterMs,
    isSip: deps.isSip,
  });
  return headHoldMs > 0
    ? { ...res, endTurn: false, recommendedWaitMs: res.recommendedWaitMs + headHoldMs }
    : res;
}

export function buildPlaneMixer(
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
