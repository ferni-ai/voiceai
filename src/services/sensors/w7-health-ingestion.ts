/**
 * W7 iOS HealthKit Daily Totals Ingestion Guard
 *
 * Enforces the W7 privacy invariant: ONLY rolling 35-day daily totals are accepted
 * from HealthKit. Raw biometric sample payloads (samples arrays, ECG/PPG waveforms,
 * beat-to-beat timestamps, or windows older than 35 days) are strictly rejected.
 * Disconnecting deletes 100% of synced summaries and sync state.
 *
 * @module services/sensors/w7-health-ingestion
 */

import type { Firestore } from '@google-cloud/firestore';

import { flagOn } from '../../config/env-flag.js';
import { cleanForFirestore, safeSet } from '../../utils/safe-firestore.js';
import { createLogger } from '../../utils/safe-logger.js';

const log = createLogger({ module: 'w7-health-ingestion' });

export const W7_SUMMARY_COLLECTION = 'ios_health_w7_summaries';
export const IOS_SENSOR_SYNC_STATE_COLLECTION = 'ios_sensor_sync_state';
export const W7_MAX_WINDOW_DAYS = 35;

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const ALLOWED_W7_DAILY_FIELDS = new Set([
  'date',
  'stepCount',
  'sleepMinutes',
  'activeEnergyKcal',
  'exerciseMinutes',
  'restingHeartRateBpm',
  'hrvSdnnMs',
  'mindfulMinutes',
]);
const FORBIDDEN_RAW_SAMPLE_KEYS = new Set([
  'samples',
  'rawSamples',
  'hkSamples',
  'biometricSamples',
  'heartRateSamples',
  'ecgWaveform',
  'ppgWaveform',
  'sleepSegments',
  'quantitySamples',
  'categorySamples',
  'workoutEvents',
  'sampleType',
  'startDate',
  'endDate',
  'uuid',
  'deviceMetadata',
]);

export interface W7DailyTotal {
  readonly date: string;
  readonly stepCount?: number;
  readonly sleepMinutes?: number;
  readonly activeEnergyKcal?: number;
  readonly exerciseMinutes?: number;
  readonly restingHeartRateBpm?: number;
  readonly hrvSdnnMs?: number;
  readonly mindfulMinutes?: number;
}

export interface W7HealthStore {
  /**
   * Stores the days, refused (false) after a disconnect unless this batch is the person's own
   * reconnect from the app, which also clears the disconnect marker.
   */
  upsertDailyTotals(
    userId: string,
    summaries: readonly W7DailyTotal[],
    nowIso: string,
    reconnect: boolean
  ): Promise<boolean>;
  pruneBeforeDate(userId: string, cutoffDate: string): Promise<number>;
  purgeAllForUser(userId: string): Promise<{ deletedSummaries: number; remaining: number }>;
}

type W7ValidationResult =
  | { readonly ok: true; readonly summaries: readonly W7DailyTotal[] }
  | { readonly ok: false; readonly code: string; readonly reason: string };

interface W7IngestResult {
  readonly status: 'disabled' | 'ingested' | 'rejected' | 'disconnected';
  readonly storedCount: number;
  readonly prunedCount: number;
  readonly code?: string;
  readonly reason?: string;
}

interface W7PurgeResult {
  readonly status: 'purged' | 'partial';
  readonly deletedSummaries: number;
  readonly remaining: number;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseUtcDayMs(dateStr: string): number | null {
  if (!ISO_DATE_RE.test(dateStr)) return null;
  const parsed = Date.parse(`${dateStr}T00:00:00.000Z`);
  return Number.isNaN(parsed) ? null : parsed;
}

function formatUtcDay(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

function parseNonNegativeNumber(value: unknown, max: number): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > max) {
    return null;
  }
  return Math.round(value * 100) / 100;
}

function validateOneDailyRow(
  row: unknown,
  nowMs: number
): W7DailyTotal | { code: string; reason: string } {
  if (!isPlainRecord(row)) {
    return { code: 'invalid_row', reason: 'Daily summary row must be an object' };
  }
  for (const key of Object.keys(row)) {
    if (FORBIDDEN_RAW_SAMPLE_KEYS.has(key)) {
      return {
        code: 'raw_sample_rejected',
        reason: `Raw biometric field "${key}" is forbidden under W7`,
      };
    }
    if (!ALLOWED_W7_DAILY_FIELDS.has(key)) {
      return {
        code: 'unknown_field_rejected',
        reason: `Unallowlisted W7 field "${key}" rejected`,
      };
    }
  }
  const dateStr = typeof row.date === 'string' ? row.date : '';
  const dayMs = parseUtcDayMs(dateStr);
  if (dayMs === null) return { code: 'invalid_date', reason: 'Summary date must be YYYY-MM-DD' };
  const ageDays = (nowMs - dayMs) / 86_400_000;
  if (ageDays > W7_MAX_WINDOW_DAYS || ageDays < -1) {
    return {
      code: 'window_exceeded',
      reason: `Summary date outside rolling ${W7_MAX_WINDOW_DAYS}-day W7 window`,
    };
  }
  const metrics: Array<[keyof Omit<W7DailyTotal, 'date'>, number]> = [
    ['stepCount', 200_000],
    ['sleepMinutes', 1_440],
    ['activeEnergyKcal', 25_000],
    ['exerciseMinutes', 1_440],
    ['restingHeartRateBpm', 240],
    ['hrvSdnnMs', 500],
    ['mindfulMinutes', 1_440],
  ];
  const out: { -readonly [K in keyof W7DailyTotal]?: W7DailyTotal[K] } = { date: dateStr };
  for (const [field, max] of metrics) {
    if (row[field] !== undefined) {
      const parsed = parseNonNegativeNumber(row[field], max);
      if (parsed === null) {
        return { code: 'invalid_metric', reason: `Metric "${field}" out of bounds` };
      }
      out[field] = parsed;
    }
  }
  return out as W7DailyTotal;
}

export function validateW7DailyBatch(payload: unknown, now: Date = new Date()): W7ValidationResult {
  if (!isPlainRecord(payload)) {
    return { ok: false, code: 'invalid_payload', reason: 'Payload must be an object' };
  }
  for (const key of Object.keys(payload)) {
    if (FORBIDDEN_RAW_SAMPLE_KEYS.has(key)) {
      return {
        ok: false,
        code: 'raw_sample_rejected',
        reason: `Raw biometric field "${key}" is forbidden under W7`,
      };
    }
  }
  if (!Array.isArray(payload.dailyTotals) || payload.dailyTotals.length === 0) {
    return {
      ok: false,
      code: 'missing_daily_totals',
      reason: 'Payload must provide non-empty dailyTotals array',
    };
  }
  if (payload.dailyTotals.length > W7_MAX_WINDOW_DAYS) {
    return {
      ok: false,
      code: 'window_exceeded',
      reason: `At most ${W7_MAX_WINDOW_DAYS} daily totals allowed`,
    };
  }
  const summaries: W7DailyTotal[] = [];
  const seenDates = new Set<string>();
  const nowMs = now.getTime();
  for (const row of payload.dailyTotals) {
    const validated = validateOneDailyRow(row, nowMs);
    if ('code' in validated) return { ok: false, code: validated.code, reason: validated.reason };
    if (seenDates.has(validated.date)) {
      return { ok: false, code: 'duplicate_date', reason: 'Duplicate daily summary date in batch' };
    }
    seenDates.add(validated.date);
    summaries.push(validated);
  }
  return { ok: true, summaries };
}

export async function ingestW7DailyTotals(
  userId: string,
  payload: unknown,
  store: W7HealthStore,
  now: Date = new Date(),
  env: NodeJS.ProcessEnv = process.env,
  reconnect = false
): Promise<W7IngestResult> {
  if (!flagOn('IOS_SENSOR_PACK', env)) {
    return { status: 'disabled', storedCount: 0, prunedCount: 0 };
  }
  const validation = validateW7DailyBatch(payload, now);
  if (!validation.ok) {
    log.warn({ code: validation.code }, 'Rejected non-W7 iOS HealthKit payload');
    return {
      status: 'rejected',
      storedCount: 0,
      prunedCount: 0,
      code: validation.code,
      reason: validation.reason,
    };
  }
  const cutoffDate = formatUtcDay(now.getTime() - W7_MAX_WINDOW_DAYS * 86_400_000);
  const stored = await store.upsertDailyTotals(
    userId,
    validation.summaries,
    new Date().toISOString(),
    reconnect
  );
  if (!stored) {
    log.info({}, 'Refused a W7 batch after a disconnect with no reconnect from the person');
    return { status: 'disconnected', storedCount: 0, prunedCount: 0 };
  }
  const prunedCount = await store.pruneBeforeDate(userId, cutoffDate);
  log.info(
    { storedCount: validation.summaries.length, prunedCount },
    'Ingested W7 iOS daily health totals'
  );
  return { status: 'ingested', storedCount: validation.summaries.length, prunedCount };
}

export async function disconnectAndPurgeW7Health(
  userId: string,
  store: W7HealthStore
): Promise<W7PurgeResult> {
  // Always purge, flag or not: days stored while IOS_SENSOR_PACK was on must still go when the
  // person disconnects after it is turned off.
  const { deletedSummaries, remaining } = await store.purgeAllForUser(userId);
  log.info({ deletedSummaries, remaining }, 'Disconnected iOS HealthKit and purged W7 summaries');
  return { status: remaining > 0 ? 'partial' : 'purged', deletedSummaries, remaining };
}

/**
 * Whether a batch may land: never after a disconnect, unless it is the person's own reconnect
 * (the app sends reconnect: true only when they turn sharing back on). A sync left running on
 * the phone sends no reconnect, so it can't sign them back up.
 */
function writeAllowed(state: unknown, reconnect: boolean): boolean {
  return reconnect || !isPlainRecord(state) || state.connected !== false;
}

/**
 * Writes a derived health summary for the person only while their sync state still reads
 * connected, checked in the same transaction as the write, so a disconnect that lands after the
 * caller's first read wins. Returns whether it wrote.
 */
export async function setIfStillConnected(
  db: Firestore,
  userId: string,
  docId: string,
  data: object
): Promise<boolean> {
  const stateRef = db.collection(IOS_SENSOR_SYNC_STATE_COLLECTION).doc(userId);
  const target = db
    .collection('bogle_users')
    .doc(userId)
    .collection(W7_SUMMARY_COLLECTION)
    .doc(docId);
  return db.runTransaction(async (tx) => {
    const state = await tx.get(stateRef);
    if (state.data()?.connected !== true) return false;
    tx.set(target, data);
    return true;
  });
}

export function createFirestoreW7Store(db: Firestore): W7HealthStore {
  const summariesCol = (userId: string) =>
    db.collection('bogle_users').doc(userId).collection(W7_SUMMARY_COLLECTION);
  return {
    async upsertDailyTotals(userId, summaries, nowIso, reconnect) {
      const stateRef = db.collection(IOS_SENSOR_SYNC_STATE_COLLECTION).doc(userId);
      // The disconnect check and every write share one transaction, so a disconnect that
      // commits mid-batch either lands first (and refuses it) or deletes what it wrote.
      return db.runTransaction(async (tx) => {
        const state = await tx.get(stateRef);
        if (!writeAllowed(state.data(), reconnect)) return false;
        for (const summary of summaries) {
          tx.set(
            summariesCol(userId).doc(summary.date),
            cleanForFirestore({ ...summary, updatedAt: nowIso }),
            { merge: true }
          );
        }
        tx.set(stateRef, {
          connected: true,
          schemaVersion: 'w7-daily-v1',
          windowDays: W7_MAX_WINDOW_DAYS,
          updatedAt: nowIso,
        });
        return true;
      });
    },
    async pruneBeforeDate(userId, cutoffDate) {
      const snap = await summariesCol(userId).where('date', '<', cutoffDate).get();
      for (const doc of snap.docs) await doc.ref.delete();
      return snap.docs.length;
    },
    async purgeAllForUser(userId) {
      // The marker goes first: every write after it is refused (see writeAllowed and
      // setIfStillConnected), and every write before it is deleted below.
      await safeSet(db.collection(IOS_SENSOR_SYNC_STATE_COLLECTION).doc(userId), {
        connected: false,
        disconnectedAt: new Date().toISOString(),
      });
      const snap = await summariesCol(userId).get();
      for (const doc of snap.docs) await doc.ref.delete();
      const remainingSnap = await summariesCol(userId).get();
      return { deletedSummaries: snap.docs.length, remaining: remainingSnap.docs.length };
    },
  };
}
