/**
 * Rust Single-Hop Human Perception & Turn-Taking Bridge (`RUST_ACOUSTIC_EOT`, off by default).
 *
 * Bridges the native Rust audio perception pipeline (`@ferni/audio`: `NativeSessionAudioPipeline`)
 * and acoustic sidecars (`@ferni/perf`: `NativeSpeakerVerifier` + `NativeAcousticEot`) into
 * Ferni's turn-taking bounded context (`overlap-arbiter.ts`, `multimodal-eot.ts`).
 *
 * - Ingests each inbound 16 kHz mono Int16 frame once (single NAPI hop)
 * - Maintains primary-caller voiceprint enrollment and flags off-axis / secondary speakers
 * - Evaluates acoustic + prosodic + inhale + WebRTC-RTT-compensated end-of-turn finality
 * - Fails open cleanly whenever native bindings are unavailable or flag is off
 *
 * @module speech/turn-taking/rust-human-perception
 */

import { createRequire } from 'node:module';
import { flagOn, type Env } from '../../config/env-flag.js';
import { createLogger } from '../../utils/safe-logger.js';
import {
  classifyOverlap,
  type OverlapArbiterDecision,
  type OverlapSignal,
} from './overlap-arbiter.js';

const log = createLogger({ module: 'RustHumanPerception' });
const require = createRequire(import.meta.url);

export function rustAcousticEotOn(env: Env = process.env): boolean {
  return flagOn('RUST_ACOUSTIC_EOT', env);
}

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

interface NativePipelineLike {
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

interface NativeSpeakerVerifierLike {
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

interface NativeAcousticEotLike {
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

function loadDefaultBindings(): NativePerceptionBindings {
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

const DEFAULT_ENTRAINMENT: EntrainmentSnapshot = {
  tempoRatio: 1.0,
  gainTrimDb: 0.0,
  warmthShelfDb: 0.0,
  intimacyMode: false,
  callerEnergyDb: -24.0,
  callerSpeechRate: 4.2,
};

function resolveModelPath(explicit: string | undefined, envKey: string): string | undefined {
  if (explicit) return explicit;
  const fromEnv = process.env[envKey]?.trim();
  return fromEnv ? fromEnv : undefined;
}

/**
 * Per-session low-level acoustic perception engine combining Rust AEC, prosody/inhale/scene
 * extraction, live speaker verification, and audio-native EOT evaluation.
 */
export class RustHumanPerceptionSession {
  private readonly pipeline: NativePipelineLike | null;
  private readonly speakerVerifier: NativeSpeakerVerifierLike | null;
  private readonly acousticEot: NativeAcousticEotLike | null;
  private readonly speakerBuffer: Int16Array;
  private speakerBufOffset = 0;
  private lastSpeakerScore = 1.0;
  private lastIsSecondary = false;
  private speakerEnrolled = false;
  private lastReport: PerceptionFrameReport | null = null;

  constructor(options: HumanPerceptionOptions = {}) {
    const bindings = options.bindings ?? loadDefaultBindings();
    const sr = options.sampleRate ?? 16_000;
    const speakerModelPath = resolveModelPath(options.speakerOnnxModelPath, 'SPEAKER_MODEL_PATH');
    const eotModelPath = resolveModelPath(options.eotOnnxModelPath, 'ACOUSTIC_EOT_MODEL_PATH');

    this.pipeline = bindings.NativeSessionAudioPipeline
      ? new bindings.NativeSessionAudioPipeline(sr, options.aecEnabled ?? true)
      : null;
    this.speakerVerifier = bindings.NativeSpeakerVerifier
      ? new bindings.NativeSpeakerVerifier(
          options.speakerEnrollMs ?? 2000,
          options.secondarySpeakerThreshold ?? 0.62,
          speakerModelPath
        )
      : null;
    this.acousticEot = bindings.NativeAcousticEot
      ? new bindings.NativeAcousticEot(0.58, 0.65, eotModelPath)
      : null;

    // 500 ms rolling buffer (8000 samples @ 16 kHz) for speaker verification scoring
    this.speakerBuffer = new Int16Array(Math.round(sr * 0.5));
  }

  get isNativePipelineActive(): boolean {
    return this.pipeline !== null;
  }

  get isSpeakerVerifierActive(): boolean {
    return this.speakerVerifier !== null;
  }

  get isAcousticEotActive(): boolean {
    return this.acousticEot !== null;
  }

  pushReferenceAudio(samples: Int16Array, sampleRate: number): void {
    this.pipeline?.pushReference(samples, sampleRate);
  }

  setAecAggression(aggression: number): void {
    this.pipeline?.setAecAggression(aggression);
  }

  resetTurn(): void {
    this.pipeline?.resetTurn();
  }

  /** Ingest one inbound 16 kHz mono mic frame and update all low-level sensors in one hop. */
  processMicFrame(samples: Int16Array, timestampMs: number): PerceptionFrameReport {
    if (!this.pipeline) {
      const fallback: PerceptionFrameReport = {
        cleanedPcm: samples,
        pGenuine: 1.0,
        echoReturnLossDb: 0,
        lagMs: null,
        isDoubleTalk: false,
        wouldSuppress: false,
        terminalF0SlopeHzPerS: 0,
        energyTrendDbPerS: 0,
        finalSyllableLengthening: 1.0,
        glottalCreakIndex: 0,
        hasTrailingInhale: false,
        silenceMs: 0,
        voicedMs: 0,
        micProximityScore: 0.7,
        noiseFloorDb: -60,
        sceneEvent: null,
        entrainment: DEFAULT_ENTRAINMENT,
        primarySpeakerScore: this.lastSpeakerScore,
        isSecondarySpeaker: this.lastIsSecondary,
        speakerEnrolled: this.speakerEnrolled,
      };
      this.lastReport = fallback;
      return fallback;
    }

    const r = this.pipeline.processMicFrame(samples, timestampMs);

    // Feed echo-cleaned genuine speech chunks into 500 ms speaker verification window
    if (this.speakerVerifier && !r.wouldSuppress && r.cleanedPcm.length > 0) {
      this.appendForSpeakerVerification(r.cleanedPcm, !r.isDoubleTalk && r.pGenuine > 0.85);
    }

    const ev = r.perception.sceneEvent;
    const report: PerceptionFrameReport = {
      cleanedPcm: r.cleanedPcm,
      pGenuine: r.pGenuine,
      echoReturnLossDb: r.echoReturnLossDb,
      lagMs: r.lagMs ?? null,
      isDoubleTalk: r.isDoubleTalk,
      wouldSuppress: r.wouldSuppress,
      terminalF0SlopeHzPerS: r.perception.terminalF0SlopeHzPerS,
      energyTrendDbPerS: r.perception.energyTrendDbPerS,
      finalSyllableLengthening: r.perception.finalSyllableLengthening,
      glottalCreakIndex: r.perception.glottalCreakIndex,
      hasTrailingInhale: r.perception.hasTrailingInhale,
      silenceMs: r.perception.silenceMs,
      voicedMs: r.perception.voicedMs,
      micProximityScore: r.perception.micProximityScore,
      noiseFloorDb: r.perception.noiseFloorDb,
      sceneEvent: ev
        ? {
            kind: ev.kind as AcousticSceneCue['kind'],
            confidence: ev.confidence,
            timestampMs: ev.timestampMs,
            durationMs: ev.durationMs,
          }
        : null,
      entrainment: {
        tempoRatio: r.entrainment.tempoRatio,
        gainTrimDb: r.entrainment.gainTrimDb,
        warmthShelfDb: r.entrainment.warmthShelfDb,
        intimacyMode: r.entrainment.intimacyMode,
        callerEnergyDb: r.entrainment.callerEnergyDb,
        callerSpeechRate: r.entrainment.callerSpeechRate,
      },
      primarySpeakerScore: this.lastSpeakerScore,
      isSecondarySpeaker: this.lastIsSecondary,
      speakerEnrolled: this.speakerEnrolled,
    };
    this.lastReport = report;
    return report;
  }

  private appendForSpeakerVerification(pcm: Int16Array, cleanPrimaryCandidate: boolean): void {
    if (!this.speakerVerifier) return;
    let srcOff = 0;
    while (srcOff < pcm.length) {
      const space = this.speakerBuffer.length - this.speakerBufOffset;
      const take = Math.min(space, pcm.length - srcOff);
      this.speakerBuffer.set(pcm.subarray(srcOff, srcOff + take), this.speakerBufOffset);
      this.speakerBufOffset += take;
      srcOff += take;

      if (this.speakerBufOffset >= this.speakerBuffer.length) {
        if (!this.speakerEnrolled && cleanPrimaryCandidate) {
          this.speakerEnrolled = this.speakerVerifier.enrollFrame(this.speakerBuffer);
        } else if (this.speakerEnrolled) {
          const scored = this.speakerVerifier.scoreFrame(this.speakerBuffer);
          this.lastSpeakerScore = scored.primarySpeakerScore;
          this.lastIsSecondary = scored.isSecondarySpeaker;
          this.speakerEnrolled = scored.enrolled;
        }
        this.speakerBufOffset = 0;
      }
    }
  }

  /** Evaluate acoustic + prosodic + inhale + WebRTC-RTT end-of-turn finality. */
  evaluateEndOfTurn(
    opts: {
      textEotProb?: number;
      webrtcRttMs?: number;
      webrtcJitterMs?: number;
      isSip?: boolean;
      trailingPcm?: Float32Array;
    } = {}
  ): AcousticEotEvaluation {
    const rep = this.lastReport;
    if (!this.acousticEot || !rep) {
      return {
        probability: opts.textEotProb ?? 0.5,
        threshold: opts.isSip ? 0.65 : 0.58,
        endTurn: (opts.textEotProb ?? 0.5) >= (opts.isSip ? 0.65 : 0.58),
        recommendedWaitMs: 350,
        source: 'fallback',
        reason: 'native_eot_unavailable',
      };
    }

    const d = this.acousticEot.evaluate(
      {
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
      },
      opts.trailingPcm
    );

    return {
      probability: d.probability,
      threshold: d.threshold,
      endTurn: d.endTurn,
      recommendedWaitMs: d.recommendedWaitMs,
      source: d.source === 'onnx_acoustic_eot' ? 'onnx_acoustic_eot' : 'prosodic_acoustic_eot',
      reason: d.reason,
    };
  }

  /**
   * Enrich an `OverlapSignal` with live Rust AEC + speaker verification measurements
   * and run the 4-class full-duplex overlap arbiter.
   */
  classifyLiveOverlap(signal: OverlapSignal): OverlapArbiterDecision {
    const rep = this.lastReport;
    const enriched: OverlapSignal = {
      ...signal,
      primarySpeakerScore:
        signal.primarySpeakerScore ?? (rep?.speakerEnrolled ? rep.primarySpeakerScore : undefined),
      isSecondarySpeaker:
        signal.isSecondarySpeaker ?? (rep?.speakerEnrolled ? rep.isSecondarySpeaker : undefined),
      vadSpeechProb:
        signal.vadSpeechProb ?? (rep ? (rep.wouldSuppress ? 0.1 : rep.pGenuine) : undefined),
    };
    return classifyOverlap(enriched);
  }

  getLatestReport(): PerceptionFrameReport | null {
    return this.lastReport;
  }
}
