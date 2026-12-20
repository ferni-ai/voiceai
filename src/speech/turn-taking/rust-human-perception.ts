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

import { flagOn, type Env } from '../../config/env-flag.js';
import {
  classifyOverlap,
  type OverlapArbiterDecision,
  type OverlapSignal,
} from './overlap-arbiter.js';
import {
  DEFAULT_ENTRAINMENT,
  EotPcmRingBuffer,
  buildEotInput,
  loadDefaultBindings,
  mapEotDecision,
  resolveModelPath,
  type AcousticEotEvaluation,
  type AcousticSceneCue,
  type HumanPerceptionOptions,
  type NativeAcousticEotLike,
  type NativePipelineLike,
  type NativeSpeakerVerifierLike,
  type PerceptionFrameReport,
} from './rust-human-perception-types.js';

export type {
  AcousticEotEvaluation,
  AcousticSceneCue,
  HumanPerceptionOptions,
  PerceptionFrameReport,
};

export function rustAcousticEotOn(env: Env = process.env): boolean {
  return flagOn('RUST_ACOUSTIC_EOT', env);
}

const PIPELINE_SAMPLE_RATE = 16_000;

/**
 * Resample inbound mono PCM to the 16 kHz cadence required by Rust `NativeSessionAudioPipeline`
 * (`SubbandAec`, `AudioProcessor`, `AcousticPerception`, `VocalEntrainer`, `NativeSpeakerVerifier`).
 * Uses a 3-tap anti-aliased decimation for 48 kHz WebRTC frames and linear interpolation otherwise.
 */
export function resamplePcmTo16k(samples: Int16Array, sampleRate: number): Int16Array {
  if (samples.length === 0 || sampleRate <= 0 || sampleRate === PIPELINE_SAMPLE_RATE) {
    return samples;
  }
  if (sampleRate === 48_000) {
    const outLen = Math.floor(samples.length / 3);
    const out = new Int16Array(outLen);
    for (let i = 0; i < outLen; i++) {
      const b = i * 3;
      out[i] = Math.round(((samples[b] ?? 0) + (samples[b + 1] ?? 0) + (samples[b + 2] ?? 0)) / 3);
    }
    return out;
  }
  const ratio = sampleRate / PIPELINE_SAMPLE_RATE;
  const outLen = Math.max(1, Math.round(samples.length / ratio));
  const out = new Int16Array(outLen);
  const last = samples.length - 1;
  for (let i = 0; i < outLen; i++) {
    const pos = i * ratio;
    const idx = Math.min(Math.floor(pos), last);
    const next = Math.min(idx + 1, last);
    const frac = pos - idx;
    out[i] = Math.round((samples[idx] ?? 0) * (1 - frac) + (samples[next] ?? 0) * frac);
  }
  return out;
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
  private readonly eotPcmRing = new EotPcmRingBuffer();
  private speakerBufOffset = 0;
  private lastSpeakerScore = 1.0;
  private lastIsSecondary = false;
  private secondaryStreak = 0;
  private speakerEnrolled = false;
  private speakerVerifyInFlight = false;
  private speakerResetEpoch = 0;
  private eotEvalInFlight = false;
  private pendingEot: {
    opts: {
      textEotProb?: number;
      webrtcRttMs?: number;
      webrtcJitterMs?: number;
      isSip?: boolean;
      trailingPcm?: Float32Array;
    };
    waiters: Array<{
      resolve: (v: AcousticEotEvaluation) => void;
      reject: (e: unknown) => void;
    }>;
  } | null = null;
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

  get isUsingOnnxEot(): boolean {
    return this.acousticEot?.isUsingOnnx() ?? false;
  }

  pushReferenceAudio(samples: Int16Array, sampleRate: number): void {
    this.pipeline?.pushReference(samples, sampleRate);
  }

  setAecAggression(aggression: number): void {
    this.pipeline?.setAecAggression(aggression);
  }

  resetTurn(): void {
    this.pipeline?.resetTurn();
    this.eotPcmRing.reset();
    // v37: Clear partial speaker buffer and stale secondary latch between turns so
    // silence+consonant onset frames never blind acoustic barge-in on the next reply.
    this.speakerBufOffset = 0;
    this.lastIsSecondary = false;
    this.secondaryStreak = 0;
    this.speakerResetEpoch += 1;
  }

  private fallbackFrameReport(samples: Int16Array, sampleRate: number): PerceptionFrameReport {
    if (this.acousticEot) this.eotPcmRing.pushInt16(samples, sampleRate);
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

  /** Ingest one inbound mono mic frame and update all low-level sensors in one hop. */
  processMicFrame(
    samples: Int16Array,
    timestampMs: number,
    sampleRate = 16_000
  ): PerceptionFrameReport {
    if (!this.pipeline) return this.fallbackFrameReport(samples, sampleRate);

    const pcm16k = resamplePcmTo16k(samples, sampleRate);
    const r = this.pipeline.processMicFrame(pcm16k, timestampMs);

    // v37/v50: Only feed actively voiced 16 kHz frames into EOT ring and speakerBuffer.
    if (!r.wouldSuppress && r.cleanedPcm.length > 0) {
      if (this.acousticEot) this.eotPcmRing.pushInt16(r.cleanedPcm, PIPELINE_SAMPLE_RATE);
      if (
        this.speakerVerifier &&
        r.perception.silenceMs <= 40 &&
        r.entrainment.callerEnergyDb >= -38
      ) {
        this.appendForSpeakerVerification(r.cleanedPcm, !r.isDoubleTalk && r.pGenuine > 0.85);
      }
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

  private applySpeakerScore(scored: {
    readonly primarySpeakerScore: number;
    readonly isSecondarySpeaker: boolean;
    readonly enrolled: boolean;
  }): void {
    this.lastSpeakerScore = scored.primarySpeakerScore;
    this.speakerEnrolled = scored.enrolled;
    if (!scored.isSecondarySpeaker) {
      this.secondaryStreak = 0;
      this.lastIsSecondary = false;
      return;
    }
    this.secondaryStreak += 1;
    // Unmistakable secondary speaker (< 0.35) blocks immediately; marginal 0.35-0.62 dips
    // (e.g. urgent "Wait, sorry..." floor-take onset) require 2 consecutive windows so they
    // never blind acoustic duplex barge-in on a single caller.
    this.lastIsSecondary = scored.primarySpeakerScore < 0.35 || this.secondaryStreak >= 2;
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
        const snapshot = new Int16Array(this.speakerBuffer);
        this.speakerBufOffset = 0;
        const verifier = this.speakerVerifier;
        if (!this.speakerEnrolled && cleanPrimaryCandidate) {
          if (typeof verifier.enrollFrameAsync === 'function') {
            if (!this.speakerVerifyInFlight) {
              this.speakerVerifyInFlight = true;
              const epoch = this.speakerResetEpoch;
              void verifier
                .enrollFrameAsync(snapshot)
                .then((enrolled) => {
                  if (epoch === this.speakerResetEpoch) this.speakerEnrolled = enrolled;
                })
                .catch(() => {})
                .finally(() => {
                  this.speakerVerifyInFlight = false;
                });
            }
          } else {
            this.speakerEnrolled = verifier.enrollFrame(snapshot);
          }
        } else if (this.speakerEnrolled) {
          if (typeof verifier.scoreFrameAsync === 'function') {
            if (!this.speakerVerifyInFlight) {
              this.speakerVerifyInFlight = true;
              const epoch = this.speakerResetEpoch;
              void verifier
                .scoreFrameAsync(snapshot)
                .then((scored) => {
                  if (epoch !== this.speakerResetEpoch) return;
                  this.applySpeakerScore(scored);
                })
                .catch(() => {})
                .finally(() => {
                  this.speakerVerifyInFlight = false;
                });
            }
          } else {
            this.applySpeakerScore(verifier.scoreFrame(snapshot));
          }
        }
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
      buildEotInput(rep, opts),
      opts.trailingPcm ?? this.eotPcmRing.snapshot()
    );
    return mapEotDecision(d);
  }

  /**
   * Run acoustic + Smart-Turn v3.2 ONNX EOT off the Node.js event loop (libuv worker pool)
   * with single-flight latest-wins coalescing so concurrent callers never stack ONNX jobs.
   */
  async evaluateEndOfTurnAsync(
    opts: {
      textEotProb?: number;
      webrtcRttMs?: number;
      webrtcJitterMs?: number;
      isSip?: boolean;
      trailingPcm?: Float32Array;
    } = {}
  ): Promise<AcousticEotEvaluation> {
    const rep = this.lastReport;
    if (!this.acousticEot || !rep || typeof this.acousticEot.evaluateAsync !== 'function') {
      return this.evaluateEndOfTurn(opts);
    }
    if (this.eotEvalInFlight) {
      return new Promise<AcousticEotEvaluation>((resolve, reject) => {
        if (this.pendingEot) {
          this.pendingEot.opts = opts;
          this.pendingEot.waiters.push({ resolve, reject });
        } else {
          this.pendingEot = { opts, waiters: [{ resolve, reject }] };
        }
      });
    }
    return this.executeSingleEotAsync(opts);
  }

  private async executeSingleEotAsync(opts: {
    textEotProb?: number;
    webrtcRttMs?: number;
    webrtcJitterMs?: number;
    isSip?: boolean;
    trailingPcm?: Float32Array;
  }): Promise<AcousticEotEvaluation> {
    const { acousticEot } = this;
    const rep = this.lastReport;
    if (!acousticEot || !rep || typeof acousticEot.evaluateAsync !== 'function') {
      return this.evaluateEndOfTurn(opts);
    }
    this.eotEvalInFlight = true;
    try {
      const d = await acousticEot.evaluateAsync(
        buildEotInput(rep, opts),
        opts.trailingPcm ?? this.eotPcmRing.snapshot()
      );
      return mapEotDecision(d);
    } finally {
      this.eotEvalInFlight = false;
      this.drainPendingEot();
    }
  }

  private drainPendingEot(): void {
    const queued = this.pendingEot;
    if (!queued) return;
    this.pendingEot = null;
    void this.executeSingleEotAsync(queued.opts).then(
      (res) => {
        for (const w of queued.waiters) w.resolve(res);
      },
      (err: unknown) => {
        for (const w of queued.waiters) w.reject(err);
      }
    );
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
