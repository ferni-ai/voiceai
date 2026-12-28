/**
 * Vocal Biomarker Sidecar & 30-Day Rolling Baseline Types
 *
 * Strictly privacy-scoped acoustic scalar summaries and caller-relative deltas:
 * - Zero clinical diagnoses (bounded 0..1 relative deviations only)
 * - Zero raw audio persistence (scalars only; no PCM buffers or transcripts)
 *
 * @module intelligence/voice-biomarkers/types
 */

import type { ParalinguisticEventKind } from '../../speech/audio-prosody/index.js';

/** Persisted 30-day rolling EWMA baseline stored at bogle_users/{uid}/vocal_baseline/current. */
export interface VocalBaselineSnapshot {
  readonly schemaVersion: 1;
  /** EWMA median pitch in semitones relative to 100 Hz. */
  readonly pitchSt: number;
  /** EWMA voiced energy in dB. */
  readonly energyDb: number;
  /** EWMA speech rate in words per voiced second (null until observed). */
  readonly speechRateWps: number | null;
  /** EWMA local cycle-to-cycle jitter (0..1). */
  readonly jitter: number;
  /** EWMA local cycle-to-cycle shimmer (0..1). */
  readonly shimmer: number;
  /** EWMA breathiness score (0..1). */
  readonly breathiness: number;
  /** EWMA harmonic-to-noise ratio (dB). */
  readonly hnrDb: number;
  /** EWMA spectral tilt (dB). */
  readonly spectralTiltDb: number;
  /** Number of voiced updates folded into this rolling baseline. */
  readonly sampleCount: number;
  /** Rolling window span in days (30). */
  readonly windowDays: number;
  /** Epoch ms of most recent update. */
  readonly updatedAtMs: number;
  /** Epoch ms when the baseline was first created. */
  readonly createdAtMs: number;
}

/**
 * Scalar acoustic observation ingested by the 5-15s sliding window sidecar.
 * Intentionally excludes raw PCM buffers and raw transcripts.
 */
export interface VocalBiomarkerObservation {
  readonly timestampMs: number;
  readonly voicedMs: number;
  readonly pitchHz: number;
  readonly energyDb: number;
  readonly speechRateWps?: number;
  readonly jitter: number;
  readonly shimmer: number;
  readonly breathiness: number;
  readonly hnrDb?: number;
  readonly f0TremorDepth?: number;
  readonly spectralTiltDb?: number;
  /** Optional turn-level text sentiment valence in [-1, 1] for prosody-text divergence. */
  readonly textValence?: number;
  /** Optional acoustic valence in [-1, 1] when already mapped from prosody. */
  readonly vocalValence?: number;
  /** Non-lexical paralinguistic events detected within this observation. */
  readonly paralinguisticEvents?: readonly ParalinguisticEventKind[];
}

/**
 * Privacy-scoped, caller-relative biomarker deltas in [0, 1].
 * Each field measures deviation relative to the caller's own rolling baseline,
 * never an absolute clinical threshold or diagnosis.
 */
export interface VocalBiomarkerDeltas {
  readonly mentalStrain: number;
  readonly distress: number;
  readonly stress: number;
  readonly exhaustion: number;
  readonly sleepPropensity: number;
  readonly lowSelfEsteem: number;
  readonly prosodyTextDivergence: number;
}

/** Output emitted by the non-blocking 5-15s VocalBiomarkerSidecar. */
export interface VocalBiomarkerReading {
  readonly windowMs: number;
  readonly voicedMs: number;
  readonly observationCount: number;
  readonly confidence: number;
  readonly deltas: VocalBiomarkerDeltas;
  readonly paralinguisticEvents: readonly ParalinguisticEventKind[];
  readonly baselineSampleCount: number;
  readonly computedAtMs: number;
}

/** L3 persistence port implemented by the L1 Firestore adapter. */
export interface VocalBaselinePort {
  load(userId: string): Promise<VocalBaselineSnapshot | null>;
  save(userId: string, snapshot: VocalBaselineSnapshot): Promise<void>;
  erase(userId: string): Promise<number>;
}
