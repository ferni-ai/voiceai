/**
 * Firestore L1 Persistence Adapter for 30-Day Rolling Per-Caller Vocal Baseline
 *
 * Persists scalar acoustic EWMA baselines at:
 *   bogle_users/{uid}/vocal_baseline/current
 *
 * Zero raw audio persistence, zero clinical diagnoses, zero PII in logs.
 * Registered in erase-user-record.ts and user-records-export.ts.
 *
 * @module services/stores/vocal-baseline-store
 */

import type { Firestore } from '@google-cloud/firestore';
import {
  cacheVocalBaseline,
  clearCachedVocalBaseline,
  clearUserVocalBiomarkerSidecars,
  isVocalBaselineErased,
  ROLLING_BASELINE_WINDOW_DAYS,
  type VocalBaselinePort,
  type VocalBaselineSnapshot,
} from '../../intelligence/voice-biomarkers/index.js';
import { cleanForFirestore, getFirestoreDb } from '../../utils/firestore-utils.js';
import { createLogger } from '../../utils/safe-logger.js';

const log = createLogger({ module: 'VocalBaselineStore' });

const VOCAL_BASELINE_ROOT = 'bogle_users';
const VOCAL_BASELINE_SUBCOLLECTION = 'vocal_baseline';
const VOCAL_BASELINE_DOC_ID = 'current';

function isValidUserId(userId: string): boolean {
  return Boolean(userId) && !userId.includes('/') && userId !== '.' && userId !== '..';
}

function parseSnapshot(raw: Record<string, unknown> | undefined): VocalBaselineSnapshot | null {
  if (!raw) return null;
  const pitchSt = typeof raw.pitchSt === 'number' ? raw.pitchSt : NaN;
  const energyDb = typeof raw.energyDb === 'number' ? raw.energyDb : NaN;
  const updatedAtMs = typeof raw.updatedAtMs === 'number' ? raw.updatedAtMs : NaN;
  if (!Number.isFinite(pitchSt) || !Number.isFinite(energyDb) || !Number.isFinite(updatedAtMs)) {
    return null;
  }
  return {
    schemaVersion: 1,
    pitchSt,
    energyDb,
    speechRateWps:
      typeof raw.speechRateWps === 'number' && Number.isFinite(raw.speechRateWps)
        ? raw.speechRateWps
        : null,
    jitter: typeof raw.jitter === 'number' && Number.isFinite(raw.jitter) ? raw.jitter : 0.01,
    shimmer: typeof raw.shimmer === 'number' && Number.isFinite(raw.shimmer) ? raw.shimmer : 0.03,
    breathiness:
      typeof raw.breathiness === 'number' && Number.isFinite(raw.breathiness)
        ? raw.breathiness
        : 0.1,
    hnrDb: typeof raw.hnrDb === 'number' && Number.isFinite(raw.hnrDb) ? raw.hnrDb : 16,
    spectralTiltDb:
      typeof raw.spectralTiltDb === 'number' && Number.isFinite(raw.spectralTiltDb)
        ? raw.spectralTiltDb
        : 0,
    sampleCount:
      typeof raw.sampleCount === 'number' && Number.isFinite(raw.sampleCount)
        ? Math.max(1, Math.floor(raw.sampleCount))
        : 1,
    windowDays:
      typeof raw.windowDays === 'number' && Number.isFinite(raw.windowDays)
        ? raw.windowDays
        : ROLLING_BASELINE_WINDOW_DAYS,
    updatedAtMs,
    createdAtMs:
      typeof raw.createdAtMs === 'number' && Number.isFinite(raw.createdAtMs)
        ? raw.createdAtMs
        : updatedAtMs,
  };
}

/** Load the caller's 30-day rolling vocal baseline from bogle_users/{uid}/vocal_baseline/current. */
async function loadVocalBaseline(
  userId: string,
  db: Firestore | null = getFirestoreDb()
): Promise<VocalBaselineSnapshot | null> {
  if (!db || !isValidUserId(userId) || isVocalBaselineErased(userId)) return null;
  const ref = db
    .collection(VOCAL_BASELINE_ROOT)
    .doc(userId)
    .collection(VOCAL_BASELINE_SUBCOLLECTION)
    .doc(VOCAL_BASELINE_DOC_ID);
  const snap = await ref.get();
  if (!snap.exists) return null;
  const parsed = parseSnapshot(snap.data() as Record<string, unknown> | undefined);
  if (parsed) {
    cacheVocalBaseline(userId, parsed);
    log.debug(
      { sampleCount: parsed.sampleCount, windowDays: parsed.windowDays },
      'Loaded persisted vocal baseline'
    );
  }
  return parsed;
}

/** Persist the caller's scalar 30-day rolling vocal baseline (zero raw audio). */
export async function saveVocalBaseline(
  userId: string,
  snapshot: VocalBaselineSnapshot,
  db: Firestore | null = getFirestoreDb()
): Promise<void> {
  if (!db || !isValidUserId(userId) || isVocalBaselineErased(userId)) return;
  const ref = db
    .collection(VOCAL_BASELINE_ROOT)
    .doc(userId)
    .collection(VOCAL_BASELINE_SUBCOLLECTION)
    .doc(VOCAL_BASELINE_DOC_ID);
  const payload = cleanForFirestore({
    schemaVersion: snapshot.schemaVersion,
    pitchSt: snapshot.pitchSt,
    energyDb: snapshot.energyDb,
    speechRateWps: snapshot.speechRateWps,
    jitter: snapshot.jitter,
    shimmer: snapshot.shimmer,
    breathiness: snapshot.breathiness,
    hnrDb: snapshot.hnrDb,
    spectralTiltDb: snapshot.spectralTiltDb,
    sampleCount: snapshot.sampleCount,
    windowDays: snapshot.windowDays,
    updatedAtMs: snapshot.updatedAtMs,
    createdAtMs: snapshot.createdAtMs,
  });
  await ref.set(payload, { merge: true });
  cacheVocalBaseline(userId, snapshot);
  log.debug(
    { sampleCount: snapshot.sampleCount, windowDays: snapshot.windowDays },
    'Saved persisted vocal baseline'
  );
}

/**
 * GDPR erasure for vocal_baseline: clears in-memory baseline cache + active sidecars
 * AND deletes every document under bogle_users/{uid}/vocal_baseline.
 */
export async function eraseVocalBaselineForUser(
  userId: string,
  db: Firestore | null = getFirestoreDb()
): Promise<number> {
  if (!isValidUserId(userId)) return 0;
  clearCachedVocalBaseline(userId, true);
  const clearedSidecars = clearUserVocalBiomarkerSidecars(userId);
  if (!db) {
    log.info({ deletedCount: 0, clearedSidecars }, 'Erased in-memory vocal baseline');
    return 0;
  }
  const col = db
    .collection(VOCAL_BASELINE_ROOT)
    .doc(userId)
    .collection(VOCAL_BASELINE_SUBCOLLECTION);
  const snap = await col.get();
  let deletedCount = 0;
  for (const doc of snap.docs) {
    await doc.ref.delete();
    deletedCount += 1;
  }
  log.info({ deletedCount, clearedSidecars }, 'Erased persisted vocal baseline');
  return deletedCount;
}

/** Create an L1 Firestore adapter implementing the L3 VocalBaselinePort. */
export function createFirestoreVocalBaselinePort(
  db: Firestore | null = getFirestoreDb()
): VocalBaselinePort {
  return {
    load: (userId) => loadVocalBaseline(userId, db),
    save: (userId, snapshot) => saveVocalBaseline(userId, snapshot, db),
    erase: (userId) => eraseVocalBaselineForUser(userId, db),
  };
}
