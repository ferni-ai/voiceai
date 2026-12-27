/**
 * SensorFM Wearable Feature Encoder
 *
 * Deterministic encoder mapping W7 rolling 35-day daily wearable aggregates into
 * a fixed 16-dimensional L2-normalized latent representation across recovery,
 * cardiovascular, sleep, and autonomic load subspaces.
 *
 * Strictly zero raw biometric persistence and zero PII in structured logs.
 *
 * @module intelligence/wearables/sensor-fm-encoder
 */

import { createHash } from 'node:crypto';

import { flagOn, type Env } from '../../config/env-flag.js';
import { createLogger } from '../../utils/safe-logger.js';
import type {
  AutonomicDomain,
  CardioDomain,
  CoachingSignals,
  DailyWearableAggregate,
  RecoveryDomain,
  SensorFMEmbedding,
  SleepDomain,
} from './sensor-fm-types.js';

export type { DailyWearableAggregate, SensorFMEmbedding };

const log = createLogger({ module: 'sensor-fm-encoder' });
const MAX_WINDOW_DAYS = 35;
const TARGET_SLEEP_MINUTES = 450;

const r4 = (n: number): number => Math.round(n * 10_000) / 10_000;
const clamp = (n: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, n));
const mean = (vs: readonly number[]): number =>
  vs.length === 0 ? 0 : vs.reduce((acc, v) => acc + v, 0) / vs.length;
const stdPop = (vs: readonly number[], avg: number): number =>
  vs.length === 0 ? 0 : Math.sqrt(vs.reduce((acc, v) => acc + (v - avg) ** 2, 0) / vs.length);

function olsSlope(values: readonly number[]): number {
  const n = values.length;
  if (n < 2) return 0;
  const xm = (n - 1) / 2;
  const ym = mean(values);
  let num = 0;
  let den = 0;
  for (let i = 0; i < n; i++) {
    const dx = i - xm;
    num += dx * (values[i]! - ym);
    den += dx * dx;
  }
  return den === 0 ? 0 : num / den;
}

function hashWindow(window: readonly DailyWearableAggregate[]): string {
  const matrix = window.map((d) => [
    r4(d.hrvRmssdMs),
    r4(d.restingHeartRateBpm),
    r4(d.sleepDurationMinutes),
    r4(d.sleepEfficiencyPct),
    r4(d.deepSleepMinutes ?? -1),
    r4(d.remSleepMinutes ?? -1),
    r4(d.steps),
    r4(d.strainScore ?? -1),
    r4(d.recoveryScore ?? -1),
  ]);
  return createHash('sha256').update(JSON.stringify(matrix)).digest('hex');
}

function l2Normalize(vec: readonly number[]): readonly number[] {
  const norm = Math.sqrt(vec.reduce((acc, v) => acc + v * v, 0));
  return norm === 0 ? vec.map(() => 0) : vec.map((v) => r4(v / norm));
}

function deriveRecovery(window: readonly DailyWearableAggregate[]): RecoveryDomain {
  const scores = window.map((d) =>
    d.recoveryScore !== undefined && Number.isFinite(d.recoveryScore)
      ? clamp(d.recoveryScore, 0, 100)
      : clamp((d.sleepDurationMinutes / TARGET_SLEEP_MINUTES) * 50, 0, 50) +
        clamp((d.sleepEfficiencyPct / 100) * 50, 0, 50)
  );
  const avg = mean(scores.slice(-Math.min(7, scores.length)));
  const readinessTier =
    avg < 40 ? 'depleted' : avg < 60 ? 'strained' : avg < 80 ? 'balanced' : 'primed';
  return {
    score: r4(avg),
    readinessTier,
    trendSlopePerDay: r4(olsSlope(scores)),
    volatility: r4(stdPop(scores, mean(scores))),
  };
}

function deriveCardio(window: readonly DailyWearableAggregate[]): CardioDomain {
  const hrv = window.map((d) => d.hrvRmssdMs);
  const rhr = window.map((d) => d.restingHeartRateBpm);
  const strain = window.map((d) => d.strainScore ?? clamp(d.steps / 1_000, 0, 21));
  const hrvBase = mean(hrv);
  const rhrBase = mean(rhr);
  const k = Math.min(7, window.length);
  return {
    hrvBaselineMs: r4(hrvBase),
    hrvDeltaPct: r4(hrvBase > 0 ? ((mean(hrv.slice(-k)) - hrvBase) / hrvBase) * 100 : 0),
    rhrBaselineBpm: r4(rhrBase),
    rhrDeltaBpm: r4(mean(rhr.slice(-k)) - rhrBase),
    loadIndex: r4(clamp(mean(strain.slice(-k)) / 21, 0, 1)),
  };
}

function deriveSleep(window: readonly DailyWearableAggregate[]): SleepDomain {
  const mins = window.map((d) => d.sleepDurationMinutes);
  const avgMin = mean(mins);
  const debt7d = mins
    .slice(-Math.min(7, mins.length))
    .reduce((acc, m) => acc + Math.max(0, TARGET_SLEEP_MINUTES - m), 0);
  const arch = window
    .filter(
      (d) =>
        d.deepSleepMinutes !== undefined &&
        d.remSleepMinutes !== undefined &&
        d.sleepDurationMinutes > 0
    )
    .map((d) =>
      clamp(((d.deepSleepMinutes ?? 0) + (d.remSleepMinutes ?? 0)) / d.sleepDurationMinutes, 0, 1)
    );
  return {
    avgDurationHours: r4(avgMin / 60),
    avgEfficiencyPct: r4(mean(window.map((d) => clamp(d.sleepEfficiencyPct, 0, 100)))),
    debtMinutes7d: r4(debt7d),
    architectureBalance: r4(arch.length > 0 ? mean(arch) : 0.4),
    regularityScore: r4(clamp(1 - stdPop(mins, avgMin) / 120, 0, 1)),
  };
}

function deriveAutonomic(
  window: readonly DailyWearableAggregate[],
  cardio: CardioDomain,
  sleep: SleepDomain
): AutonomicDomain {
  const hrv = window.map((d) => d.hrvRmssdMs);
  const avg = mean(hrv);
  const std = stdPop(hrv, avg);
  const z = std > 0 ? ((hrv[hrv.length - 1] ?? avg) - avg) / std : 0;
  const balance = clamp(0.5 + z * 0.2 - cardio.rhrDeltaBpm * 0.04, 0, 1);
  const load = clamp(
    0.45 * cardio.loadIndex + 0.35 * clamp(sleep.debtMinutes7d / 600, 0, 1) + 0.2 * (1 - balance),
    0,
    1
  );
  const overreachingRisk =
    load >= 0.7 || z <= -1.5 ? 'high' : load >= 0.45 || z <= -0.75 ? 'moderate' : 'low';
  return {
    balanceIndex: r4(balance),
    allostaticLoad: r4(load),
    overreachingRisk,
    latestHrvZScore: r4(z),
  };
}

function buildCoachingSignals(
  recovery: RecoveryDomain,
  autonomic: AutonomicDomain,
  sleep: SleepDomain
): CoachingSignals {
  if (recovery.readinessTier === 'depleted' || autonomic.overreachingRisk === 'high') {
    return {
      recommendedIntensity: 'rest',
      preferredBctBias: 'micro_habit_tiny_step',
      summaryLine: `Recovery ${recovery.readinessTier} (${Math.round(recovery.score)}/100); high autonomic load (HRV z=${autonomic.latestHrvZScore.toFixed(2)}); prioritize sleep recovery and tiny-step habits.`,
    };
  }
  if (recovery.readinessTier === 'strained' || autonomic.overreachingRisk === 'moderate') {
    return {
      recommendedIntensity: 'gentle',
      preferredBctBias: 'hold_ambiguity',
      summaryLine: `Recovery ${recovery.readinessTier} (${Math.round(recovery.score)}/100), avg sleep ${sleep.avgDurationHours.toFixed(1)}h; keep coaching cadence gentle.`,
    };
  }
  if (recovery.readinessTier === 'primed') {
    return {
      recommendedIntensity: 'push',
      preferredBctBias: 'woop_implementation_intention',
      summaryLine: `Recovery primed (${Math.round(recovery.score)}/100), avg sleep ${sleep.avgDurationHours.toFixed(1)}h; strong readiness for stretch habits.`,
    };
  }
  return {
    recommendedIntensity: 'moderate',
    preferredBctBias: 'mi_change_talk',
    summaryLine: `Recovery balanced (${Math.round(recovery.score)}/100), avg sleep ${sleep.avgDurationHours.toFixed(1)}h; steady habit progression supported.`,
  };
}

/** Encode 35-day daily wearable aggregates into a deterministic SensorFM embedding. */
export function encodeSensorFMFeatures(
  aggregates: readonly DailyWearableAggregate[],
  options?: { readonly enabled?: boolean; readonly env?: Env }
): SensorFMEmbedding | null {
  if (!(options?.enabled ?? flagOn('SENSOR_FM_ENCODER', options?.env))) return null;
  const valid = aggregates
    .filter(
      (d) =>
        Number.isFinite(d.hrvRmssdMs) &&
        Number.isFinite(d.restingHeartRateBpm) &&
        Number.isFinite(d.sleepDurationMinutes) &&
        Number.isFinite(d.sleepEfficiencyPct) &&
        Number.isFinite(d.steps)
    )
    .slice(-MAX_WINDOW_DAYS);
  if (valid.length === 0) return null;

  const recovery = deriveRecovery(valid);
  const cardio = deriveCardio(valid);
  const sleep = deriveSleep(valid);
  const autonomicLoad = deriveAutonomic(valid, cardio, sleep);
  const coachingSignals = buildCoachingSignals(recovery, autonomicLoad, sleep);
  const tierVal =
    recovery.readinessTier === 'primed'
      ? 1
      : recovery.readinessTier === 'balanced'
        ? 0.66
        : recovery.readinessTier === 'strained'
          ? 0.33
          : 0;
  const riskVal =
    autonomicLoad.overreachingRisk === 'high'
      ? 1
      : autonomicLoad.overreachingRisk === 'moderate'
        ? 0.5
        : 0;
  const rawLatent = [
    recovery.score / 100,
    clamp(recovery.trendSlopePerDay / 5, -1, 1),
    clamp(recovery.volatility / 30, 0, 1),
    tierVal,
    clamp(cardio.hrvBaselineMs / 100, 0, 2),
    clamp(cardio.hrvDeltaPct / 30, -1, 1),
    clamp(cardio.rhrDeltaBpm / 10, -1, 1),
    cardio.loadIndex,
    clamp(sleep.avgDurationHours / 9, 0, 1.5),
    sleep.avgEfficiencyPct / 100,
    clamp(sleep.debtMinutes7d / 600, 0, 1),
    sleep.regularityScore,
    autonomicLoad.balanceIndex,
    autonomicLoad.allostaticLoad,
    clamp(autonomicLoad.latestHrvZScore / 3, -1, 1),
    riskVal,
  ];
  const inputHash = hashWindow(valid);
  log.info(
    {
      windowDays: valid.length,
      readinessTier: recovery.readinessTier,
      overreachingRisk: autonomicLoad.overreachingRisk,
      inputHashPrefix: inputHash.slice(0, 12),
    },
    'Encoded SensorFM wearable features'
  );
  return {
    schemaVersion: 'sensor-fm-v1',
    windowDays: valid.length,
    inputHash,
    latentVector: l2Normalize(rawLatent),
    domains: { recovery, cardiovascular: cardio, sleep, autonomicLoad },
    coachingSignals,
  };
}

/** Format a SensorFM embedding into a concise, zero-PII coaching context line. */
export function formatSensorFMCoachingContext(embedding: SensorFMEmbedding): string {
  return (
    `[SENSOR_FM ${embedding.windowDays}d] ${embedding.coachingSignals.summaryLine} ` +
    `Intensity=${embedding.coachingSignals.recommendedIntensity}, BCT=${embedding.coachingSignals.preferredBctBias}.`
  );
}
