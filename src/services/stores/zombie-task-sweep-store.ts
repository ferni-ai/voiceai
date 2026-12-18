/**
 * Firestore L4 adapter for the scheduled zombie-task sweep job.
 *
 * Uses `safeUpdate` for all writes (never raw `.update()` / `.set()`).
 *
 * @module services/stores/zombie-task-sweep-store
 */

import type { Firestore } from '@google-cloud/firestore';
import { getFirestoreDb } from '../../utils/firestore-utils.js';
import { safeUpdate } from '../../utils/safe-firestore.js';
import type { ZombieTaskSweepStore, ZombieTaskUserDoc } from '../../tasks/scheduled/index.js';

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

export function firestoreZombieTaskSweepStore(
  dbProvider: () => Firestore | null = getFirestoreDb
): ZombieTaskSweepStore | null {
  const db = dbProvider();
  if (!db) return null;

  return {
    async fetchUsersPage(
      limit: number,
      cursor: string | null
    ): Promise<{
      readonly users: readonly ZombieTaskUserDoc[];
      readonly nextCursor: string | null;
    }> {
      let query = db.collection('bogle_users').orderBy('__name__').limit(limit);
      if (cursor) query = query.startAfter(cursor);
      const snap = await query.get();
      const users: ZombieTaskUserDoc[] = snap.docs.map((doc) => {
        const data = doc.data();
        const prod = isRecord(data?.productivityData) ? data.productivityData : null;
        const tasks = prod && Array.isArray(prod.tasks) ? prod.tasks : [];
        return { userId: doc.id, tasks };
      });
      const nextCursor = snap.docs.length > 0 ? snap.docs[snap.docs.length - 1].id : null;
      return { users, nextCursor };
    },

    async saveUserTasks(userId: string, updatedTasks: readonly unknown[]): Promise<void> {
      await safeUpdate(db.collection('bogle_users').doc(userId), {
        'productivityData.tasks': updatedTasks,
      });
    },
  };
}
