/**
 * 15s Vocal Biomarker Sidecar & 30-Day Rolling Baseline Unit Tests
 *
 * Fictional fixtures only. Verifies 5-15s sliding window, caller-relative deltas,
 * zero clinical diagnoses, and 30-day rolling EWMA baseline decay/rollover.
 */
import { describe, expect, it } from 'vitest';
import { ROLLING_BASELINE_WINDOW_DAYS, vocalBiomarkerSidecarOn } from '../index.js';
import { updateRollingBaseline } from '../rolling-baseline.js';
import { VocalBiomarkerSidecar } from '../sidecar.js';
import type { VocalBiomarkerObservation } from '../types.js';

const CLINICAL_TERMS = /\b(depression|adhd|ptsd|bipolar|insomnia|disorder|diagnosis|diagnos)/i;

function baseObs(
  timestampMs: number,
  overrides: Partial<VocalBiomarkerObservation> = {}
): VocalBiomarkerObservation {
  return {
    timestampMs,
    voicedMs: 2000,
    pitchHz: 165,
    energyDb: -22,
    speechRateWps: 3.0,
    jitter: 0.008,
    shimmer: 0.025,
    breathiness: 0.1,
    hnrDb: 21,
    f0TremorDepth: 0.005,
    spectralTiltDb: 8,
    ...overrides,
  };
}

describe('VocalBiomarkerSidecar (5-15s non-blocking window)', () => {
  it('defaults off and stays inert when VOCAL_BIOMARKER_SIDECAR is unset', () => {
    expect(vocalBiomarkerSidecarOn({})).toBe(false);
    const sidecar = new VocalBiomarkerSidecar();
    expect(sidecar.ingest(baseObs(10_000, { voicedMs: 6000 }), {})).toBeUndefined();
  });

  it('emits privacy-scoped caller-relative deltas over 5-15s with zero clinical diagnoses', () => {
    const env = { VOCAL_BIOMARKER_SIDECAR: 'on' };
    const baseline = updateRollingBaseline(null, baseObs(1_000))!;
    const sidecar = new VocalBiomarkerSidecar(baseline);

    // Below 5s window -> warming up
    expect(sidecar.ingest(baseObs(2_000, { voicedMs: 1200 }), env)).toBeUndefined();

    // Baseline-matching speech over 6s -> near-zero relative deltas
    const calmReading = sidecar.ingest(baseObs(8_000, { voicedMs: 2000 }), env)!;
    expect(calmReading).toBeDefined();
    expect(calmReading.windowMs).toBeGreaterThanOrEqual(5_000);
    expect(calmReading.windowMs).toBeLessThanOrEqual(15_000);
    expect(calmReading.deltas.mentalStrain).toBeLessThan(0.15);
    expect(calmReading.deltas.distress).toBeLessThan(0.15);
    expect(calmReading.deltas.exhaustion).toBeLessThan(0.15);

    // Strained + masked speech (positive text valence +0.85, strained/exhausted voice)
    const strainedSidecar = new VocalBiomarkerSidecar(baseline);
    strainedSidecar.ingest(
      baseObs(10_000, {
        voicedMs: 2500,
        pitchHz: 132,
        energyDb: -32,
        speechRateWps: 1.7,
        jitter: 0.065,
        shimmer: 0.16,
        breathiness: 0.55,
        hnrDb: 9,
        f0TremorDepth: 0.075,
        spectralTiltDb: -3,
        textValence: 0.85,
        paralinguisticEvents: ['sigh', 'voice_crack_or_sob'],
      }),
      env
    );
    const strained = strainedSidecar.ingest(
      baseObs(17_000, {
        voicedMs: 3000,
        pitchHz: 130,
        energyDb: -33,
        speechRateWps: 1.6,
        jitter: 0.07,
        shimmer: 0.18,
        breathiness: 0.58,
        hnrDb: 8,
        f0TremorDepth: 0.08,
        spectralTiltDb: -4,
        textValence: 0.85,
        paralinguisticEvents: ['sigh'],
      }),
      env
    )!;

    expect(strained.deltas.mentalStrain).toBeGreaterThan(0.45);
    expect(strained.deltas.distress).toBeGreaterThan(0.5);
    expect(strained.deltas.exhaustion).toBeGreaterThan(0.55);
    expect(strained.deltas.sleepPropensity).toBeGreaterThan(0.5);
    expect(strained.deltas.lowSelfEsteem).toBeGreaterThan(0.45);
    expect(strained.deltas.prosodyTextDivergence).toBeGreaterThan(0.6);

    // Zero clinical diagnosis terms anywhere in serialized reading
    expect(JSON.stringify(strained)).not.toMatch(CLINICAL_TERMS);
    for (const val of Object.values(strained.deltas)) {
      expect(Number.isFinite(val) && val >= 0 && val <= 1).toBe(true);
    }
  });

  it('trims observations older than 15s and rolls 30-day baseline cleanly', () => {
    const env = { VOCAL_BIOMARKER_SIDECAR: 'on' };
    const start = 1_700_000_000_000;
    const b1 = updateRollingBaseline(null, baseObs(start))!;
    const bShort = updateRollingBaseline(
      b1,
      baseObs(start + 10_000, { voicedMs: 700, energyDb: -14 })
    )!;
    const bFull = updateRollingBaseline(
      b1,
      baseObs(start + 10_000, { voicedMs: 2000, energyDb: -14 })
    )!;
    expect(bShort.energyDb).toBeLessThan(bFull.energyDb);

    // >30 days later rolls forward as a fresh window
    const bExpired = updateRollingBaseline(
      bFull,
      baseObs(start + (ROLLING_BASELINE_WINDOW_DAYS + 2) * 86_400_000, { energyDb: -30 })
    )!;
    expect(bExpired.sampleCount).toBe(1);
    expect(bExpired.energyDb).toBe(-30);

    const sidecar = new VocalBiomarkerSidecar(b1);
    sidecar.ingest(baseObs(1_000, { voicedMs: 2000 }), env);
    sidecar.ingest(baseObs(10_000, { voicedMs: 2000 }), env);
    const trimmed = sidecar.ingest(baseObs(22_000, { voicedMs: 2000 }), env)!;
    expect(trimmed.observationCount).toBe(2); // 1_000 evicted (>15s before 22_000)
    expect(trimmed.windowMs).toBeLessThanOrEqual(15_000);
  });
});
