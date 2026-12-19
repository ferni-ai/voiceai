/**
 * Non-Blocking 5-15s Vocal Biomarker Sidecar
 *
 * Aggregates scalar acoustic observations over a bounded 5-15s sliding window
 * and emits privacy-scoped deltas strictly relative to the caller's own 30-day
 * rolling baseline. Never persists raw audio, never emits clinical diagnoses,
 * and logs zero PII (numeric telemetry only).
 *
 * Gated behind VOCAL_BIOMARKER_SIDECAR (default off).
 *
 * @module intelligence/voice-biomarkers/sidecar
 */

import { flagOn, type Env } from '../../config/env-flag.js';
import type { ParalinguisticEventKind } from '../../speech/audio-prosody/index.js';
import { createLogger } from '../../utils/safe-logger.js';
import { clamp01, computeBiomarkerDeltas } from './deltas.js';
import {
  cacheVocalBaseline,
  getCachedVocalBaseline,
  isVocalBaselineErased,
  observationConfidence,
  updateRollingBaseline,
} from './rolling-baseline.js';
import type {
  VocalBaselineSnapshot,
  VocalBiomarkerObservation,
  VocalBiomarkerReading,
} from './types.js';

const log = createLogger({ module: 'VocalBiomarkerSidecar' });

const MIN_WINDOW_MS = 5_000;
const MAX_WINDOW_MS = 15_000;
const MAX_OBSERVATIONS = 750;

/** VOCAL_BIOMARKER_SIDECAR (config/flags/VOCAL_BIOMARKER_SIDECAR.ts). */
export function vocalBiomarkerSidecarOn(env: Env = process.env): boolean {
  return flagOn('VOCAL_BIOMARKER_SIDECAR', env);
}

/**
 * Sliding 5-15s non-blocking vocal biomarker sidecar for a single voice session.
 */
export class VocalBiomarkerSidecar {
  private readonly window: VocalBiomarkerObservation[] = [];
  private baseline: VocalBaselineSnapshot | null;
  private lastReading: VocalBiomarkerReading | undefined;

  constructor(initialBaseline: VocalBaselineSnapshot | null = null) {
    this.baseline = initialBaseline;
  }

  seedBaseline(snapshot: VocalBaselineSnapshot): void {
    this.baseline = snapshot;
  }

  getBaseline(): VocalBaselineSnapshot | null {
    return this.baseline;
  }

  getLastReading(): VocalBiomarkerReading | undefined {
    return this.lastReading;
  }

  clear(): void {
    this.window.length = 0;
    this.baseline = null;
    this.lastReading = undefined;
  }

  /**
   * Ingest one scalar acoustic observation (synchronous, non-blocking).
   * Returns a VocalBiomarkerReading once the active sliding window spans >= 5s
   * (trimmed to at most 15s), or undefined while warming up or when flag is off.
   */
  ingest(
    obs: VocalBiomarkerObservation,
    env: Env = process.env
  ): VocalBiomarkerReading | undefined {
    if (!vocalBiomarkerSidecarOn(env)) return undefined;
    const obsConf = observationConfidence(obs.voicedMs);
    if (obsConf <= 0) return this.lastReading;

    this.window.push(obs);
    if (this.window.length > MAX_OBSERVATIONS) this.window.shift();

    const cutoff = obs.timestampMs - MAX_WINDOW_MS;
    while (this.window.length > 0 && this.window[0].timestampMs < cutoff) {
      this.window.shift();
    }

    const comparisonBaseline = this.baseline ?? updateRollingBaseline(null, obs);
    const updatedBaseline = updateRollingBaseline(this.baseline, obs);
    if (updatedBaseline) this.baseline = updatedBaseline;
    if (!comparisonBaseline || this.window.length === 0) return undefined;

    const first = this.window[0];
    const spanMs = Math.min(MAX_WINDOW_MS, Math.max(0, obs.timestampMs - first.timestampMs));
    const totalVoicedMs = this.window.reduce((sum, item) => sum + item.voicedMs, 0);
    const effectiveWindowMs = Math.max(spanMs, totalVoicedMs);

    if (effectiveWindowMs < MIN_WINDOW_MS) {
      return undefined;
    }

    const eventSet = new Set<ParalinguisticEventKind>();
    for (const item of this.window) {
      if (!item.paralinguisticEvents) continue;
      for (const kind of item.paralinguisticEvents) eventSet.add(kind);
    }
    const paralinguisticEvents = [...eventSet];
    const deltas = computeBiomarkerDeltas(this.window, comparisonBaseline, paralinguisticEvents);
    const windowRatio = Math.min(1, effectiveWindowMs / MAX_WINDOW_MS);
    const confidence = clamp01(0.35 + 0.65 * windowRatio * Math.min(1, totalVoicedMs / 4000));

    const reading: VocalBiomarkerReading = {
      windowMs: Math.round(effectiveWindowMs),
      voicedMs: Math.round(totalVoicedMs),
      observationCount: this.window.length,
      confidence,
      deltas,
      paralinguisticEvents,
      baselineSampleCount: this.baseline?.sampleCount ?? 1,
      computedAtMs: obs.timestampMs,
    };
    this.lastReading = reading;

    log.debug(
      {
        windowMs: reading.windowMs,
        voicedMs: reading.voicedMs,
        observationCount: reading.observationCount,
        confidence: Number(reading.confidence.toFixed(3)),
      },
      'Computed vocal biomarker sidecar reading'
    );
    return reading;
  }
}

const sessionSidecars = new Map<string, VocalBiomarkerSidecar>();
const sessionOwners = new Map<string, string>();

/** Get or create the session-scoped non-blocking vocal biomarker sidecar. */
export function getVocalBiomarkerSidecar(
  sessionId: string,
  userId?: string
): VocalBiomarkerSidecar {
  let sidecar = sessionSidecars.get(sessionId);
  if (!sidecar) {
    const cached = userId ? (getCachedVocalBaseline(userId) ?? null) : null;
    sidecar = new VocalBiomarkerSidecar(cached);
    sessionSidecars.set(sessionId, sidecar);
  }
  if (userId) sessionOwners.set(sessionId, userId);
  return sidecar;
}

/** Feed a scalar observation into a session's sidecar and sync the caller's cached baseline. */
export function recordVocalBiomarkerObservation(
  sessionId: string,
  obs: VocalBiomarkerObservation,
  userId?: string,
  env: Env = process.env
): VocalBiomarkerReading | undefined {
  if (!vocalBiomarkerSidecarOn(env)) return undefined;
  if (userId && isVocalBaselineErased(userId)) return undefined;
  const sidecar = getVocalBiomarkerSidecar(sessionId, userId);
  const reading = sidecar.ingest(obs, env);
  const nextBaseline = sidecar.getBaseline();
  if (userId && nextBaseline) {
    cacheVocalBaseline(userId, nextBaseline);
  }
  return reading;
}

/** Clean up a session's sidecar on call end (called via caller prosody cleanup hook). */
export function removeVocalBiomarkerSidecar(sessionId: string): void {
  const existing = sessionSidecars.get(sessionId);
  if (existing) {
    existing.clear();
    sessionSidecars.delete(sessionId);
  }
  sessionOwners.delete(sessionId);
}

/** Evict every active sidecar owned by a user during GDPR account erasure. */
export function clearUserVocalBiomarkerSidecars(userId: string): number {
  let cleared = 0;
  for (const [sessionId, owner] of sessionOwners.entries()) {
    if (owner === userId) {
      removeVocalBiomarkerSidecar(sessionId);
      cleared += 1;
    }
  }
  return cleared;
}
