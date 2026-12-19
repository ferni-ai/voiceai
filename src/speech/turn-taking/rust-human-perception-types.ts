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

export interface NativeSpeakerVerifyResultLike {
  primarySpeakerScore: number;
  isSecondarySpeaker: boolean;
  enrolled: boolean;
  enrolledMs: number;
  usingOnnx: boolean;
}

export interface NativeSpeakerVerifierLike {
  enrollFrame: (samples: Int16Array) => boolean;
  enrollFrameAsync?: (samples: Int16Array) => Promise<boolean>;
  scoreFrame: (samples: Int16Array) => NativeSpeakerVerifyResultLike;
  scoreFrameAsync?: (samples: Int16Array) => Promise<NativeSpeakerVerifyResultLike>;
  reset: () => void;
}

export interface NativeAcousticEotInputLike {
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
}

export interface NativeAcousticEotDecisionLike {
  probability: number;
  threshold: number;
  endTurn: boolean;
  recommendedWaitMs: number;
  source: string;
  reason: string;
}

export interface NativeAcousticEotLike {
  evaluate: (
    input: NativeAcousticEotInputLike,
    trailingPcm?: Float32Array
  ) => NativeAcousticEotDecisionLike;
  evaluateAsync?: (
    input: NativeAcousticEotInputLike,
    trailingPcm?: Float32Array
  ) => Promise<NativeAcousticEotDecisionLike>;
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

const EOT_TARGET_RATE = 16_000;
const EOT_MAX_SAMPLES = EOT_TARGET_RATE * 8; // 8 s right-aligned window for Smart-Turn v3.2 ONNX
const EOT_MIN_SAMPLES = 2_560; // 160 ms minimum speech/silence context

/** Bounded 8 s @ 16 kHz Float32 rolling buffer feeding Smart-Turn v3.2 Whisper log-Mel ONNX. */
export class EotPcmRingBuffer {
  private readonly ring = new Float32Array(EOT_MAX_SAMPLES);
  private writePos = 0;
  private filled = 0;

  pushInt16(samples: Int16Array, sampleRate = EOT_TARGET_RATE): void {
    if (samples.length === 0) return;
    const step =
      sampleRate > EOT_TARGET_RATE ? Math.max(1, Math.round(sampleRate / EOT_TARGET_RATE)) : 1;
    for (let i = 0; i < samples.length; i += step) {
      let acc = 0;
      const end = Math.min(i + step, samples.length);
      for (let j = i; j < end; j++) acc += samples[j] ?? 0;
      this.ring[this.writePos] = acc / (end - i) / 32768;
      this.writePos = (this.writePos + 1) % EOT_MAX_SAMPLES;
      if (this.filled < EOT_MAX_SAMPLES) this.filled += 1;
    }
  }

  snapshot(): Float32Array | undefined {
    if (this.filled < EOT_MIN_SAMPLES) return undefined;
    const out = new Float32Array(this.filled);
    if (this.filled < EOT_MAX_SAMPLES) {
      out.set(this.ring.subarray(0, this.filled));
      return out;
    }
    const tailLen = EOT_MAX_SAMPLES - this.writePos;
    out.set(this.ring.subarray(this.writePos), 0);
    if (this.writePos > 0) out.set(this.ring.subarray(0, this.writePos), tailLen);
    return out;
  }

  reset(): void {
    this.writePos = 0;
    this.filled = 0;
  }
}

export function buildEotInput(
  rep: PerceptionFrameReport,
  opts: { textEotProb?: number; webrtcRttMs?: number; webrtcJitterMs?: number; isSip?: boolean }
): NativeAcousticEotInputLike {
  return {
    terminalF0SlopeHzPerS: rep.terminalF0SlopeHzPerS,
    energyTrendDbPerS: rep.energyTrendDbPerS,
    finalSyllableLengthening: rep.finalSyllableLengthening,
    glottalCreakIndex: rep.glottalCreakIndex,
    hasTrailingInhale: rep.hasTrailingInhale,
    silenceMs: rep.silenceMs,
    voicedMs: rep.voicedMs,
    textEotProb: opts.textEotProb,
    webrtcRttMs: opts.webrtcRttMs,
    webrtcJitterMs: opts.webrtcJitterMs,
    isSip: opts.isSip,
  };
}

export function mapEotDecision(d: NativeAcousticEotDecisionLike): AcousticEotEvaluation {
  return {
    probability: d.probability,
    threshold: d.threshold,
    endTurn: d.endTurn,
    recommendedWaitMs: d.recommendedWaitMs,
    source: d.source === 'onnx_acoustic_eot' ? 'onnx_acoustic_eot' : 'prosodic_acoustic_eot',
    reason: d.reason,
  };
}
