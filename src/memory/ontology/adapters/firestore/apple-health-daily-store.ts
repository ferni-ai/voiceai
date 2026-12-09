/**
 * Firestore adapter for `AppleHealthDailyStorePort` under `apple_health_data/{uid}/daily/{date}`.
 *
 * Lives strictly under `src/memory/ontology/adapters/firestore/` (memory-purity invariant).
 * Stores summary-only W7 daily totals (zero raw samples, zero source names) using
 * `cleanForFirestore`, and deletes 100% of `apple_health_data/{uid}/daily` on disconnect.
 *
 * @module memory/ontology/adapters/firestore/apple-health-daily-store
 */

import type { CollectionReference, Firestore } from '@google-cloud/firestore';
import { createLogger } from '../../../../utils/safe-logger.js';
import { isCalendarDay } from '../../domain/ids.js';
import {
  APPLE_HEALTH_RETENTION_DAYS,
  parseAppleHealthV2DailyTotals,
  type AppleHealthDailyStorePort,
  type AppleHealthDailyTotals,
} from '../../ports/wellness.js';

const log = createLogger({ module: 'ontology-apple-health-daily-store' });
const UID_RE = /^[\w:.@+-]{1,200}$/;

function assertValidUid(uid: string): void {
  if (!UID_RE.test(uid) || uid.includes('..')) {
    throw new Error('apple-health-daily-store: refusing an invalid user id');
  }
}

export function appleHealthDailyCollection(db: Firestore, uid: string): CollectionReference {
  assertValidUid(uid);
  return db.collection('apple_health_data').doc(uid).collection('daily');
}

function cleanForFirestore(day: AppleHealthDailyTotals): Record<string, unknown> {
  return {
    date: day.date,
    asleepMinutes: day.asleepMinutes,
    inBedMinutes: day.inBedMinutes,
    bedtimeSlot15m: day.bedtimeSlot15m,
    wakeSlot15m: day.wakeSlot15m,
    steps: day.steps,
    workoutCount: day.workoutCount,
    workoutMinutes: day.workoutMinutes,
    workoutCoarseTypes: [...day.workoutCoarseTypes],
    restingHeartRateBpm: day.restingHeartRateBpm,
    mindfulMinutes: day.mindfulMinutes,
  };
}

/** Creates a Firestore-backed `AppleHealthDailyStorePort` over `db`. */
export function firestoreAppleHealthDailyStore(db: Firestore): AppleHealthDailyStorePort {
  return {
    async writeDailyTotals(userId, day) {
      assertValidUid(userId);
      if (!isCalendarDay(day.date)) {
        throw new Error('apple-health-daily-store: invalid calendar day');
      }
      const checked = parseAppleHealthV2DailyTotals(day);
      if (!checked.ok) {
        throw new Error(
          `apple-health-daily-store: refusing invalid daily totals (${checked.reason})`
        );
      }
      const ref = appleHealthDailyCollection(db, userId).doc(day.date);
      const payload = cleanForFirestore(checked.day);
      await db.runTransaction(async (tx) => {
        tx.set(ref, payload);
      });
    },

    async listDailyTotals(userId, opts = {}) {
      assertValidUid(userId);
      const cap = Math.max(
        1,
        Math.min(opts.maxDays ?? APPLE_HEALTH_RETENTION_DAYS, APPLE_HEALTH_RETENTION_DAYS)
      );
      const snap = await appleHealthDailyCollection(db, userId)
        .limit(cap * 2)
        .get();
      const out: AppleHealthDailyTotals[] = [];
      for (const doc of snap.docs) {
        const parsed = parseAppleHealthV2DailyTotals({ date: doc.id, ...(doc.data() as object) });
        if (parsed.ok) {
          out.push(parsed.day);
        } else {
          log.warn(
            { uid: userId, dayId: doc.id, reason: parsed.reason },
            'Skipped unreadable Apple Health v2 daily doc'
          );
        }
      }
      return out.sort((a, b) => a.date.localeCompare(b.date)).slice(-cap);
    },

    async deleteAllDailyTotals(userId) {
      assertValidUid(userId);
      const col = appleHealthDailyCollection(db, userId);
      const snap = await col.limit(500).get();
      let deleted = 0;
      for (const doc of snap.docs) {
        await doc.ref.delete();
        deleted++;
      }
      log.info({ uid: userId, deletedCount: deleted }, 'Deleted Apple Health v2 daily collection');
      return deleted;
    },

    async countDailyTotals(userId) {
      assertValidUid(userId);
      const snap = await appleHealthDailyCollection(db, userId).limit(500).get();
      return snap.docs.length;
    },

    async pruneOlderThan(userId, cutoffDate) {
      assertValidUid(userId);
      if (!isCalendarDay(cutoffDate)) return 0;
      const snap = await appleHealthDailyCollection(db, userId).limit(500).get();
      let pruned = 0;
      for (const doc of snap.docs) {
        if (doc.id < cutoffDate) {
          await doc.ref.delete();
          pruned++;
        }
      }
      return pruned;
    },
  };
}
