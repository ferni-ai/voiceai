/**
 * Types & native binding loader for `RustHumanPerceptionSession` (`RUST_ACOUSTIC_EOT`).
 *
 * @module speech/turn-taking/rust-human-perception-types
 */

import { createRequire } from 'node:module';
import { createLogger } from '../../utils/safe-logger.js';

const log = createLogger({ module: 'RustHumanPerception' });
const require = createRequire(import.meta.url);

export interface AcousticSceneCue {
  readonly kind:
    | 'pre_speech_inhale'
    | 'doorbell_chime'
    | 'percussive_click'
    | 'cough_or_throat_clear'
    | 'laughter_burst'
    | 'sniffle_or_cry';
  readonly confidence: number;
  readonly timestampMs: number;
  readonly durationMs: number;
}

export interface EntrainmentSnapshot {
  readonly tempoRatio: number;
  readonly gainTrimDb: number;
  readonly warmthShelfDb: number;
  readonly intimacyMode: boolean;
  readonly callerEnergyDb: number;
  readonly callerSpeechRate: number;
}

export interface PerceptionFrameReport {
  readonly cleanedPcm: Int16Array;
  readonly pGenuine: number;
  readonly echoReturnLossDb: number;
  readonly lagMs: number | null;
  readonly isDoubleTalk: boolean;
  readonly wouldSuppress: boolean;
  readonly terminalF0SlopeHzPerS: number;
  readonly energyTrendDbPerS: number;
  readonly finalSyllableLengthening: number;
  readonly glottalCreakIndex: number;
  readonly hasTrailingInhale: boolean;
  readonly silenceMs: number;
  readonly voicedMs: number;
  readonly micProximityScore: number;
  readonly noiseFloorDb: number;
  readonly sceneEvent: AcousticSceneCue | null;
  readonly entrainment: EntrainmentSnapshot;
  readonly primarySpeakerScore: number;
  readonly isSecondarySpeaker: boolean;
  readonly speakerEnrolled: boolean;
}

export interface AcousticEotEvaluation {
  readonly probability: number;
  readonly threshold: number;
  readonly endTurn: boolean;
  readonly recommendedWaitMs: number;
  readonly source: 'onnx_acoustic_eot' | 'prosodic_acoustic_eot' | 'fallback';
  readonly reason: string;
}

export interface NativePipelineLike {
  pushReference: (samples: Int16Array, sampleRate: number) => void;
  setAecAggression: (aggression: number) => void;
  resetTurn: () => void;
  processMicFrame: (
    samples: Int16Array,
    timestampMs: number
  ) => {
    cleanedPcm: Int16Array;
    pGenuine: number;
    echoReturnLossDb: number;
    lagMs?: number | null;
    isDoubleTalk: boolean;
    wouldSuppress: boolean;
    perception: {
      terminalF0SlopeHzPerS: number;
      energyTrendDbPerS: number;
      finalSyllableLengthening: number;
      glottalCreakIndex: number;
      hasTrailingInhale: boolean;
      silenceMs: number;
      voicedMs: number;
      micProximityScore: number;
      noiseFloorDb: number;
      sceneEvent?: {
        kind: string;
        confidence: number;
        timestampMs: number;
        durationMs: number;
      } | null;
    };
    entrainment: {
      tempoRatio: number;
      gainTrimDb: number;
      warmthShelfDb: number;
      intimacyMode: boolean;
      callerEnergyDb: number;
      callerSpeechRate: number;
    };
  };
}

export interface NativeSpeakerVerifierLike {
  enrollFrame: (samples: Int16Array) => boolean;
  scoreFrame: (samples: Int16Array) => {
    primarySpeakerScore: number;
    isSecondarySpeaker: boolean;
    enrolled: boolean;
    enrolledMs: number;
    usingOnnx: boolean;
  };
  reset: () => void;
}

export interface NativeAcousticEotLike {
  evaluate: (
    input: {
      terminalF0SlopeHzPerS: number;
      energyTrendDbPerS: number;
      finalSyllableLengthening: number;
      glottalCreakIndex: number;
      hasTrailingInhale: boolean;
      silenceMs: number;
      voicedMs: number;
      textEotProb?: number;
      webrtcRttMs?: number;
      webrtcJitterMs?: number;
      isSip?: boolean;
    },
    trailingPcm?: Float32Array
  ) => {
    probability: number;
    threshold: number;
    endTurn: boolean;
    recommendedWaitMs: number;
    source: string;
    reason: string;
  };
  isUsingOnnx: () => boolean;
}

export interface NativePerceptionBindings {
  NativeSessionAudioPipeline?: new (
    sampleRate?: number,
    aecEnabled?: boolean
  ) => NativePipelineLike;
  NativeSpeakerVerifier?: new (
    minEnrollMs?: number,
    secondaryThreshold?: number,
    onnxModelPath?: string
  ) => NativeSpeakerVerifierLike;
  NativeAcousticEot?: new (
    threshold?: number,
    sipThreshold?: number,
    onnxModelPath?: string
  ) => NativeAcousticEotLike;
}

export interface HumanPerceptionOptions {
  readonly sampleRate?: number;
  readonly aecEnabled?: boolean;
  readonly speakerEnrollMs?: number;
  readonly secondarySpeakerThreshold?: number;
  readonly speakerOnnxModelPath?: string;
  readonly eotOnnxModelPath?: string;
  readonly bindings?: NativePerceptionBindings;
}

export const DEFAULT_ENTRAINMENT: EntrainmentSnapshot = {
  tempoRatio: 1.0,
  gainTrimDb: 0.0,
  warmthShelfDb: 0.0,
  intimacyMode: false,
  callerEnergyDb: -24.0,
  callerSpeechRate: 4.2,
};

export function loadDefaultBindings(): NativePerceptionBindings {
  const out: NativePerceptionBindings = {};
  try {
    const audioMod = require('@ferni/audio') as Partial<NativePerceptionBindings>;
    if (typeof audioMod.NativeSessionAudioPipeline === 'function') {
      out.NativeSessionAudioPipeline = audioMod.NativeSessionAudioPipeline;
    }
  } catch (error) {
    log.debug({ error: String(error) }, '@ferni/audio NativeSessionAudioPipeline unavailable');
  }
  try {
    const perfMod = require('@ferni/perf') as Partial<NativePerceptionBindings>;
    if (typeof perfMod.NativeSpeakerVerifier === 'function') {
      out.NativeSpeakerVerifier = perfMod.NativeSpeakerVerifier;
    }
    if (typeof perfMod.NativeAcousticEot === 'function') {
      out.NativeAcousticEot = perfMod.NativeAcousticEot;
    }
  } catch (error) {
    log.debug({ error: String(error) }, '@ferni/perf acoustic sidecars unavailable');
  }
  return out;
}

export function resolveModelPath(explicit: string | undefined, envKey: string): string | undefined {
  if (explicit) return explicit;
  const fromEnv = process.env[envKey]?.trim();
  return fromEnv ? fromEnv : undefined;
}
