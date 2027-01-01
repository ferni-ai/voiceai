/**
 * Hourly passive biometric sync & SensorFM latent encoding job (`/api/jobs/passive-sync`).
 *
 * Reads rolling 35-day daily totals stored under `bogle_users/{uid}/ios_health_w7_summaries`
 * (written by iOS W7 HealthKit ingestion) and nested `BiometricReading` documents under
 * `bogle_users/{uid}/biometric_readings`, then computes deterministic zero-PII `SensorFM`
 * coaching embeddings when `SENSOR_FM_ENCODER=on`.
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
import {
  IOS_SENSOR_SYNC_STATE_COLLECTION,
  setIfStillConnected,
  W7_MAX_WINDOW_DAYS,
  W7_SUMMARY_COLLECTION,
} from '../../services/sensors/w7-health-ingestion.js';
import { cleanForFirestore, getFirestoreDb } from '../../utils/firestore-utils.js';
import { createLogger } from '../../utils/safe-logger.js';
import { sendJson } from './helpers.js';

const log = createLogger({ module: 'PassiveSyncJob' });
const SENSOR_FM_LATEST_DOC_ID = 'sensor_fm_latest';
const PAGE_SIZE = 100;
const MAX_USERS_PER_RUN = 500;
const TARGET_SLEEP_MINUTES = 450;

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

const finiteNum = (...values: unknown[]): number | undefined => {
  for (const v of values) {
    if (typeof v === 'number' && Number.isFinite(v)) return v;
  }
  return undefined;
};

const rec = (v: unknown): Record<string, unknown> | undefined =>
  typeof v === 'object' && v !== null && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : undefined;

function extractDay(doc: Record<string, unknown>): string {
  if (typeof doc.date === 'string' && /^\d{4}-\d{2}-\d{2}/.test(doc.date)) {
    return doc.date.slice(0, 10);
  }
  const ts = doc.timestamp;
  if (typeof ts === 'number' && Number.isFinite(ts)) {
    return new Date(ts).toISOString().slice(0, 10);
  }
  if (typeof ts === 'string' && !Number.isNaN(Date.parse(ts))) {
    return new Date(ts).toISOString().slice(0, 10);
  }
  const toDate = rec(ts)?.toDate;
  if (typeof toDate === 'function') {
    const d = (toDate as () => Date)();
    if (d instanceof Date && !Number.isNaN(d.getTime())) return d.toISOString().slice(0, 10);
  }
  return '';
}

function normalizeDailyBiometricDoc(doc: Record<string, unknown>): DailyWearableAggregate | null {
  const day = extractDay(doc);
  const sleep = rec(doc.sleep);
  const hrv = rec(doc.hrv);
  const heartRate = rec(doc.heartRate);
  const activity = rec(doc.activity);

  const sleepMin = finiteNum(doc.sleepDurationMinutes, doc.sleepMinutes, sleep?.totalDuration);
  const hrvMs = finiteNum(doc.hrvRmssdMs, doc.hrvSdnnMs, doc.hrvMs, hrv?.rmssd);
  const restingHr = finiteNum(doc.restingHeartRateBpm, doc.restingHr, heartRate?.resting);
  const steps = finiteNum(doc.steps, doc.stepCount, activity?.steps);

  // Require real measured core metrics rather than fabricating defaults.
  if (
    !day ||
    sleepMin === undefined ||
    hrvMs === undefined ||
    restingHr === undefined ||
    steps === undefined
  ) {
    return null;
  }

  const efficiency = finiteNum(doc.sleepEfficiencyPct, sleep?.sleepEfficiency, sleep?.efficiency);
  const explicitRecovery = finiteNum(doc.recoveryScore, doc.readinessScore);
  // W7 iOS daily totals omit sleepEfficiencyPct; derive recovery purely from measured sleep duration.
  const recoveryScore =
    explicitRecovery ??
    (efficiency === undefined
      ? Math.min(100, Math.max(0, Math.round((sleepMin / TARGET_SLEEP_MINUTES) * 100)))
      : undefined);

  return {
    day,
    hrvRmssdMs: hrvMs,
    restingHeartRateBpm: restingHr,
    sleepDurationMinutes: sleepMin,
    sleepEfficiencyPct: efficiency ?? 0,
    steps,
    ...(recoveryScore !== undefined ? { recoveryScore } : {}),
  };
}

/** Pure mapper + encoder from stored daily biometric docs to a zero-PII SensorFM summary. */
export function encodeUserBiometricWindow(
  rawDocs: ReadonlyArray<Record<string, unknown>>,
  env: Env = process.env
): PassiveSyncEncodedSummary | null {
  const byDay = new Map<string, DailyWearableAggregate>();
  for (const doc of rawDocs) {
    const agg = normalizeDailyBiometricDoc(doc);
    if (agg) byDay.set(agg.day, agg);
  }
  const aggregates = Array.from(byDay.values())
    .sort((a, b) => a.day.localeCompare(b.day))
    .slice(-W7_MAX_WINDOW_DAYS);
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

async function loadUserBiometricRows(
  userRef: FirebaseFirestore.DocumentReference
): Promise<Array<Record<string, unknown>>> {
  const w7Snap = await userRef
    .collection(W7_SUMMARY_COLLECTION)
    .orderBy('date', 'desc')
    .limit(W7_MAX_WINDOW_DAYS)
    .get()
    .catch(() => null);
  const w7Rows = (w7Snap?.docs ?? [])
    .filter((d) => d.id !== SENSOR_FM_LATEST_DOC_ID)
    .map((d) => d.data() as Record<string, unknown>);
  if (w7Rows.length > 0) return w7Rows;

  const readingsSnap = await userRef
    .collection('biometric_readings')
    .orderBy('timestamp', 'desc')
    .limit(W7_MAX_WINDOW_DAYS)
    .get()
    .catch(() => null);
  return (readingsSnap?.docs ?? [])
    .filter((d) => d.id !== SENSOR_FM_LATEST_DOC_ID)
    .map((d) => d.data() as Record<string, unknown>);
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
    let checked = 0;
    let encoded = 0;
    let lastDoc: FirebaseFirestore.QueryDocumentSnapshot | undefined;

    while (checked < MAX_USERS_PER_RUN) {
      let query = db
        .collection(IOS_SENSOR_SYNC_STATE_COLLECTION)
        .orderBy('__name__')
        .limit(PAGE_SIZE);
      if (lastDoc) query = query.startAfter(lastDoc);
      // eslint-disable-next-line no-await-in-loop -- cursor-paginated scan
      const pageSnap = await query.get();
      if (pageSnap.empty) break;
      lastDoc = pageSnap.docs[pageSnap.docs.length - 1];

      for (const stateDoc of pageSnap.docs) {
        if (checked >= MAX_USERS_PER_RUN) break;
        const state = stateDoc.data() as Record<string, unknown>;
        if (state.connected !== true) continue;
        const userRef = db.collection('bogle_users').doc(stateDoc.id);
        // eslint-disable-next-line no-await-in-loop
        const userSnap = await userRef.get().catch(() => null);
        const userData = (userSnap?.data() as Record<string, unknown> | undefined) ?? {};
        if (userData.erasing === true || userData.minorHeld === true) continue;
        checked++;
        // eslint-disable-next-line no-await-in-loop
        const rows = await loadUserBiometricRows(userRef);
        if (rows.length === 0) continue;
        const summary = encodeUserBiometricWindow(rows);
        if (!summary) continue;
        if (!dryRun) {
          // Written only if they are still connected when it lands, not just when first read.
          // eslint-disable-next-line no-await-in-loop
          const wrote = await setIfStillConnected(
            db,
            stateDoc.id,
            SENSOR_FM_LATEST_DOC_ID,
            cleanForFirestore(summary)
          );
          if (!wrote) continue;
        }
        encoded++;
      }
      if (pageSnap.docs.length < PAGE_SIZE) break;
    }

    sendJson(res, 200, { success: true, job: 'passive-sync', dryRun, checked, encoded });
  } catch (err) {
    log.error({ error: String(err) }, 'Passive sync job failed');
    sendJson(res, 500, { success: false, job: 'passive-sync', error: 'Passive sync failed' });
  }
}
