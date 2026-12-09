/**
 * Firestore adapter for facts-backfill.ts (MEMORY_ONE_STORE).
 *
 * Isolates all @google-cloud/firestore queries for backfilling active dynamic_facts and
 * world_facts into canonical bogle_users/{uid}/facts, enforcing fail-closed minor-care,
 * crisis-hold, and forgotten-topic guards.
 *
 * @module memory/adapters/firestore/facts-backfill-store
 */
import type { Firestore } from '@google-cloud/firestore';
import { firestoreForgottenStore } from './forgotten-store.js';
import { proposeFact } from '../../writer/memory-writer.js';
import type { FactsBackfillPort } from '../../writer/facts-backfill.js';

/** Builds the Firestore-backed port for backfillUserFacts. */
export function firestoreFactsBackfillPort(db: Firestore): FactsBackfillPort {
  return {
    async isMinorHeld(userId) {
      const [holdSnap, userSnap] = await Promise.all([
        db.collection('minor_care_holds').doc(userId).get(),
        db.collection('bogle_users').doc(userId).get(),
      ]);
      const hold = holdSnap.exists ? (holdSnap.data() ?? {}) : {};
      const user = userSnap.exists ? (userSnap.data() ?? {}) : {};
      return hold.held === true || hold.active === true || user.minorCareHold === true;
    },
    async hasCrisisHold(userId) {
      const [userSnap, crisisSnap] = await Promise.all([
        db.collection('bogle_users').doc(userId).get(),
        db.collection('bogle_users').doc(userId).collection('crisis_events').limit(1).get(),
      ]);
      const user = userSnap.exists ? (userSnap.data() ?? {}) : {};
      if (user.crisisHold === true || user.activeCrisis === true) return true;
      return crisisSnap.docs.some((d) => {
        const data = d.data();
        return data.active === true || data.resolvedAt === null;
      });
    },
    async readForgotten(userId) {
      const { topics } = await firestoreForgottenStore(db).readForgotten(userId);
      return topics;
    },
    async listDynamicFacts(userId) {
      const snap = await db
        .collection('bogle_users')
        .doc(userId)
        .collection('dynamic_facts')
        .get();
      return snap.docs.map((d) => ({ id: d.id, data: d.data() }));
    },
    async listWorldFacts(userId) {
      const snap = await db
        .collection('bogle_users')
        .doc(userId)
        .collection('world_facts')
        .get();
      return snap.docs.map((d) => ({ id: d.id, data: d.data() }));
    },
    async propose(userId, proposal, env) {
      return proposeFact(db, userId, proposal, env);
    },
  };
}
