/**
 * Native iOS Sensor Pack ingestion guards and privacy validators.
 *
 * @module services/sensors
 */

export {
  validateEphemeralEvents,
  validateHashedContactLookup,
  validatePlaceArrivalCue,
} from './ios-sensor-validators.js';
export {
  IOS_SENSOR_SYNC_STATE_COLLECTION,
  W7_MAX_WINDOW_DAYS,
  W7_SUMMARY_COLLECTION,
  createFirestoreW7Store,
  disconnectAndPurgeW7Health,
  ingestW7DailyTotals,
  validateW7DailyBatch,
  type W7DailyTotal,
  type W7HealthStore,
} from './w7-health-ingestion.js';
