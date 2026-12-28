/**
 * Maya Health Analyst — Nature PHA Sandboxed Wearable Quantitative Sub-Agent
 *
 * Computes deterministic 35-day HealthKit/Whoop rolling linear regressions,
 * HRV/sleep recovery anomaly z-scores, and trend slopes inside the isolated
 * PHA sandbox, paired with optional SensorFM latent embeddings.
 *
 * Zero raw biometric persistence and zero PII in structured logs.
 *
 * @module agents/cognition/data-science-sandbox/maya-health-analyst
 */

import { createHash } from 'node:crypto';

import { flagOn, type Env } from '../../../config/env-flag.js';
import {
  encodeSensorFMFeatures,
  formatSensorFMCoachingContext,
  type DailyWearableAggregate,
  type SensorFMEmbedding,
} from '../../../intelligence/wearables/index.js';
import { createLogger } from '../../../utils/safe-logger.js';
import {
  runSandboxedAnalysis,
  verifyNumericProvenance,
  type ProvenanceReceipt,
} from './sandbox-runner.js';

const log = createLogger({ module: 'maya-health-analyst' });

const MAX_WINDOW_DAYS = 35;

const MAYA_HEALTH_SCRIPT = `
import math, statistics

rows = DATA["rows"]
n = len(rows)
if n < 2:
    raise ValueError("need_at_least_2_days")

hrv = [float(r[0]) for r in rows]
rhr = [float(r[1]) for r in rows]
sleep_min = [float(r[2]) for r in rows]
sleep_eff = [float(r[3]) for r in rows]
recovery = [float(r[4]) for r in rows]

def ols(ys):
    m = len(ys)
    xm = (m - 1) / 2.0
    ym = sum(ys) / m
    num = sum((i - xm) * (ys[i] - ym) for i in range(m))
    den = sum((i - xm) ** 2 for i in range(m))
    slope = num / den if den > 0 else 0.0
    intercept = ym - slope * xm
    ss_tot = sum((y - ym) ** 2 for y in ys)
    ss_res = sum((ys[i] - (intercept + slope * i)) ** 2 for i in range(m))
    r2 = 1.0 - (ss_res / ss_tot) if ss_tot > 0 else 0.0
    return slope, intercept, max(0.0, min(1.0, r2))

def zscore(ys):
    avg = statistics.fmean(ys)
    std = statistics.pstdev(ys)
    return (ys[-1] - avg) / std if std > 0 else 0.0

def delta7_pct(ys):
    base = statistics.fmean(ys)
    recent = statistics.fmean(ys[-min(7, len(ys)):])
    return ((recent - base) / base) * 100.0 if base > 0 else 0.0

hrv_slope, hrv_intercept, hrv_r2 = ols(hrv)
sleep_slope, sleep_intercept, sleep_r2 = ols(sleep_min)
rhr_slope, _, _ = ols(rhr)
rec_slope, _, _ = ols(recovery)

hrv_z = zscore(hrv)
sleep_z = zscore(sleep_min)
rhr_z = zscore(rhr)
rec_z = zscore(recovery)
anomaly_z = min(hrv_z, sleep_z, rec_z, -rhr_z)

RESULT = {
    "windowDays": float(n),
    "hrvMeanMs": statistics.fmean(hrv),
    "hrvSlopePerDay": hrv_slope,
    "hrvIntercept": hrv_intercept,
    "hrvR2": hrv_r2,
    "hrvLatestZScore": hrv_z,
    "hrv7dVs35dPct": delta7_pct(hrv),
    "rhrMeanBpm": statistics.fmean(rhr),
    "rhrSlopePerDay": rhr_slope,
    "rhrLatestZScore": rhr_z,
    "sleepMeanMinutes": statistics.fmean(sleep_min),
    "sleepMeanEfficiencyPct": statistics.fmean(sleep_eff),
    "sleepMinutesSlopePerDay": sleep_slope,
    "sleepIntercept": sleep_intercept,
    "sleepR2": sleep_r2,
    "sleepLatestZScore": sleep_z,
    "sleep7dVs35dPct": delta7_pct(sleep_min),
    "recoveryMeanScore": statistics.fmean(recovery),
    "recoverySlopePerDay": rec_slope,
    "recoveryLatestZScore": rec_z,
    "recoveryAnomalyZScore": anomaly_z,
}
`.trim();

export const MAYA_HEALTH_SCRIPT_SHA256 = createHash('sha256')
  .update(MAYA_HEALTH_SCRIPT)
  .digest('hex');

interface MayaHealthMetrics {
  readonly windowDays: number;
  readonly hrvMeanMs: number;
  readonly hrvSlopePerDay: number;
  readonly hrvIntercept: number;
  readonly hrvR2: number;
  readonly hrvLatestZScore: number;
  readonly hrv7dVs35dPct: number;
  readonly rhrMeanBpm: number;
  readonly rhrSlopePerDay: number;
  readonly rhrLatestZScore: number;
  readonly sleepMeanMinutes: number;
  readonly sleepMeanEfficiencyPct: number;
  readonly sleepMinutesSlopePerDay: number;
  readonly sleepIntercept: number;
  readonly sleepR2: number;
  readonly sleepLatestZScore: number;
  readonly sleep7dVs35dPct: number;
  readonly recoveryMeanScore: number;
  readonly recoverySlopePerDay: number;
  readonly recoveryLatestZScore: number;
  readonly recoveryAnomalyZScore: number;
}

export interface MayaHealthAnalysis {
  readonly metrics: MayaHealthMetrics;
  readonly anomalyDetected: boolean;
  readonly provenance: ProvenanceReceipt;
  readonly sensorFm: SensorFMEmbedding | null;
}

function toMetrics(raw: Readonly<Record<string, number>>): MayaHealthMetrics {
  return {
    windowDays: raw.windowDays ?? 0,
    hrvMeanMs: raw.hrvMeanMs ?? 0,
    hrvSlopePerDay: raw.hrvSlopePerDay ?? 0,
    hrvIntercept: raw.hrvIntercept ?? 0,
    hrvR2: raw.hrvR2 ?? 0,
    hrvLatestZScore: raw.hrvLatestZScore ?? 0,
    hrv7dVs35dPct: raw.hrv7dVs35dPct ?? 0,
    rhrMeanBpm: raw.rhrMeanBpm ?? 0,
    rhrSlopePerDay: raw.rhrSlopePerDay ?? 0,
    rhrLatestZScore: raw.rhrLatestZScore ?? 0,
    sleepMeanMinutes: raw.sleepMeanMinutes ?? 0,
    sleepMeanEfficiencyPct: raw.sleepMeanEfficiencyPct ?? 0,
    sleepMinutesSlopePerDay: raw.sleepMinutesSlopePerDay ?? 0,
    sleepIntercept: raw.sleepIntercept ?? 0,
    sleepR2: raw.sleepR2 ?? 0,
    sleepLatestZScore: raw.sleepLatestZScore ?? 0,
    sleep7dVs35dPct: raw.sleep7dVs35dPct ?? 0,
    recoveryMeanScore: raw.recoveryMeanScore ?? 0,
    recoverySlopePerDay: raw.recoverySlopePerDay ?? 0,
    recoveryLatestZScore: raw.recoveryLatestZScore ?? 0,
    recoveryAnomalyZScore: raw.recoveryAnomalyZScore ?? 0,
  };
}

/**
 * Run Maya's sandboxed 35-day HealthKit/Whoop quantitative analysis.
 * Returns null when PHA_DATA_SCIENCE_SANDBOX is off or fewer than 2 valid days exist.
 */
export async function runMayaHealthAnalysis(
  aggregates: readonly DailyWearableAggregate[],
  options?: { readonly enabled?: boolean; readonly env?: Env; readonly sensorFmEnabled?: boolean }
): Promise<MayaHealthAnalysis | null> {
  const isEnabled = options?.enabled ?? flagOn('PHA_DATA_SCIENCE_SANDBOX', options?.env);
  if (!isEnabled) return null;

  const window = aggregates
    .filter(
      (d) =>
        Number.isFinite(d.hrvRmssdMs) &&
        Number.isFinite(d.restingHeartRateBpm) &&
        Number.isFinite(d.sleepDurationMinutes) &&
        Number.isFinite(d.sleepEfficiencyPct) &&
        Number.isFinite(d.steps)
    )
    .slice(-MAX_WINDOW_DAYS);
  if (window.length < 2) return null;

  const rows = window.map((d) => [
    d.hrvRmssdMs,
    d.restingHeartRateBpm,
    d.sleepDurationMinutes,
    d.sleepEfficiencyPct,
    d.recoveryScore ??
      Math.min(
        100,
        Math.max(0, (d.sleepDurationMinutes / 450) * 50 + (d.sleepEfficiencyPct / 100) * 50)
      ),
  ]);

  const result = await runSandboxedAnalysis({
    code: MAYA_HEALTH_SCRIPT,
    schemaId: 'maya-health-35d-v1',
    data: { rows },
    enabled: true,
    env: options?.env,
  });
  if (!result.ok) return null;

  const verification = verifyNumericProvenance(result.receipt, MAYA_HEALTH_SCRIPT_SHA256);
  if (!verification.valid) {
    log.warn({ reason: verification.reason }, 'Rejected Maya health provenance receipt');
    return null;
  }

  const metrics = toMetrics(verification.verifiedNumericOutput);
  const anomalyDetected = metrics.recoveryAnomalyZScore <= -1.5;
  const sensorFm = encodeSensorFMFeatures(window, {
    enabled: options?.sensorFmEnabled,
    env: options?.env,
  });

  log.info(
    {
      windowDays: window.length,
      codeSha256Prefix: result.receipt.codeSha256.slice(0, 12),
      anomalyDetected,
      hasSensorFm: sensorFm !== null,
    },
    'Completed Maya 35-day wearable analysis'
  );
  return { metrics, anomalyDetected, provenance: result.receipt, sensorFm };
}

/** Format verified Maya health analysis into a grounded, zero-PII voice summary. */
export function formatMayaHealthSummary(analysis: MayaHealthAnalysis): string {
  const { metrics, anomalyDetected, sensorFm } = analysis;
  const lines = [
    `Over ${metrics.windowDays} days, average HRV is ${metrics.hrvMeanMs.toFixed(1)} ms (slope ${metrics.hrvSlopePerDay >= 0 ? '+' : ''}${metrics.hrvSlopePerDay.toFixed(2)} ms/day, latest z=${metrics.hrvLatestZScore.toFixed(2)}), average sleep is ${(metrics.sleepMeanMinutes / 60).toFixed(1)} hours (slope ${metrics.sleepMinutesSlopePerDay >= 0 ? '+' : ''}${metrics.sleepMinutesSlopePerDay.toFixed(2)} min/day).`,
  ];
  if (anomalyDetected) {
    lines.push(
      `Recovery dip flagged (anomaly z=${metrics.recoveryAnomalyZScore.toFixed(2)}); ease intensity and prioritize recovery.`
    );
  }
  if (sensorFm) {
    lines.push(formatSensorFMCoachingContext(sensorFm));
  }
  return lines.join(' ');
}
