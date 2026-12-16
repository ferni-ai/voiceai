/**
 * Hourly passive biometric sync & SensorFM latent encoding job (`/api/jobs/passive-sync`).
 *
 * Reads rolling 35-day daily totals stored under `bogle_users/{uid}/biometric_readings`
 * (written by iOS W7 HealthKit, Oura, Whoop, or Garmin) and computes deterministic
 * zero-PII `SensorFM` coaching embeddings when `SENSOR_FM_ENCODER=on`.
 *
 * @module api/scheduled-jobs/passive-sync-job
 */

import type { IncomingMessage, ServerResponse } from 'http';
import { flagOn, type Env } from '../../config/env-flag.js';
import {
  encodeSensorFMFeatures,
  formatSensorFMCoachingContext,
  type DailyWearableAggregate,
} from '../../intelligence/wearables/index.js';
import { cleanForFirestore, getFirestoreDb } from '../../utils/firestore-utils.js';
import { createLogger } from '../../utils/safe-logger.js';
import { sendJson } from './helpers.js';

const log = createLogger({ module: 'PassiveSyncJob' });
const MAX_USERS_PER_RUN = 150;

export interface PassiveSyncEncodedSummary {
  readonly schemaVersion: string;
  readonly windowDays: number;
  readonly inputHash: string;
  readonly readinessTier: string;
  readonly overreachingRisk: string;
  readonly recommendedIntensity: string;
  readonly preferredBctBias: string;
  readonly coachingContextLine: string;
  readonly updatedAt: string;
}

const numOr = (v: unknown, fallback: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? v : fallback;

/** Pure mapper + encoder from stored daily biometric docs to a zero-PII SensorFM summary. */
export function encodeUserBiometricWindow(
  rawDocs: ReadonlyArray<Record<string, unknown>>,
  env: Env = process.env
): PassiveSyncEncodedSummary | null {
  const aggregates: DailyWearableAggregate[] = [];
  for (const doc of rawDocs) {
    const date = typeof doc.date === 'string' ? doc.date : '';
    const sleepMin = numOr(doc.sleepDurationMinutes ?? doc.sleepMinutes, NaN);
    if (!date || !Number.isFinite(sleepMin)) continue;
    aggregates.push({
      day: date,
      hrvRmssdMs: numOr(doc.hrvRmssdMs ?? doc.hrvSdnnMs ?? doc.hrvMs, 48),
      restingHeartRateBpm: numOr(doc.restingHeartRateBpm ?? doc.restingHr, 60),
      sleepDurationMinutes: sleepMin,
      sleepEfficiencyPct: numOr(doc.sleepEfficiencyPct, 85),
      steps: numOr(doc.steps ?? doc.stepCount, 5_000),
      ...(typeof doc.recoveryScore === 'number' ? { recoveryScore: doc.recoveryScore } : {}),
    });
  }
  const embedding = encodeSensorFMFeatures(aggregates, { env });
  if (!embedding) return null;
  return {
    schemaVersion: embedding.schemaVersion,
    windowDays: embedding.windowDays,
    inputHash: embedding.inputHash,
    readinessTier: embedding.domains.recovery.readinessTier,
    overreachingRisk: embedding.domains.autonomicLoad.overreachingRisk,
    recommendedIntensity: embedding.coachingSignals.recommendedIntensity,
    preferredBctBias: embedding.coachingSignals.preferredBctBias,
    coachingContextLine: formatSensorFMCoachingContext(embedding),
    updatedAt: new Date().toISOString(),
  };
}

export async function handlePassiveSyncJob(
  req: IncomingMessage,
  res: ServerResponse
): Promise<void> {
  const url = new URL(req.url ?? '/', 'http://localhost');
  const dryRun = url.searchParams.get('dryRun') === 'true';
  if (!flagOn('SENSOR_FM_ENCODER')) {
    sendJson(res, 200, { success: true, job: 'passive-sync', checked: 0, skipped: 'flag_off' });
    return;
  }
  try {
    const db = getFirestoreDb();
    if (!db) throw new Error('Firestore unavailable');
    const usersSnap = await db.collection('bogle_users').limit(MAX_USERS_PER_RUN).get();
    let checked = 0;
    let encoded = 0;
    for (const userDoc of usersSnap.docs) {
      const data = userDoc.data() as Record<string, unknown>;
      if (data.erasing === true || data.minorHeld === true) continue;
      checked++;
      const readingsCol = userDoc.ref.collection('biometric_readings');
      // eslint-disable-next-line no-await-in-loop -- bounded per-user sequential sync
      const snap = await readingsCol
        .limit(35)
        .get()
        .catch(() => null);
      if (!snap || snap.empty) continue;
      const rows = snap.docs
        .filter((d) => d.id !== 'sensor_fm_latest')
        .map((d) => d.data() as Record<string, unknown>);
      const summary = encodeUserBiometricWindow(rows);
      if (!summary) continue;
      if (!dryRun) {
        // eslint-disable-next-line no-await-in-loop
        await readingsCol.doc('sensor_fm_latest').set(cleanForFirestore(summary));
      }
      encoded++;
    }
    sendJson(res, 200, { success: true, job: 'passive-sync', dryRun, checked, encoded });
  } catch (err) {
    log.error({ error: String(err) }, 'Passive sync job failed');
    sendJson(res, 500, { success: false, job: 'passive-sync', error: String(err) });
  }
}
