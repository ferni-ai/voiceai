/**
 * Reader for the persisted SensorFM passive-sync coaching summary.
 *
 * Stored under `bogle_users/{uid}/ios_health_w7_summaries/sensor_fm_latest`
 * so disconnecting iOS HealthKit (`disconnectAndPurgeW7Health`) and account
 * erasure automatically purge it along with W7 daily totals.
 *
 * @module services/superhuman/sensor-fm-reader
 */

import { flagOn, type Env } from '../../config/env-flag.js';
import { getFirestoreDb } from './firestore-utils.js';

const SENSOR_FM_LATEST_DOC_ID = 'sensor_fm_latest';
const W7_SUMMARY_SUBCOLLECTION = 'ios_health_w7_summaries';

/** Load the latest zero-PII SensorFM coaching line for a user, or '' when disabled/absent. */
export async function loadSensorFMCoachingContext(
  userId: string,
  env: Env = process.env
): Promise<string> {
  if (!userId || !flagOn('SENSOR_FM_ENCODER', env)) return '';
  const db = getFirestoreDb();
  if (!db) return '';
  try {
    const snap = await db
      .collection('bogle_users')
      .doc(userId)
      .collection(W7_SUMMARY_SUBCOLLECTION)
      .doc(SENSOR_FM_LATEST_DOC_ID)
      .get();
    if (!snap.exists) return '';
    const line = (snap.data() as Record<string, unknown> | undefined)?.coachingContextLine;
    return typeof line === 'string' && line.trim() ? line.trim() : '';
  } catch {
    return '';
  }
}
