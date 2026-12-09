/**
 * Firestore adapter for the nightly MEMORY_VALIDITY transition job (#4664).
 *
 * Reads user ids without profile payloads (so MINOR_CARE holds run first),
 * loads dynamic_facts without requiring new composite indexes, and commits
 * additive past-state updates in bounded batches via cleanForFirestore.
 *
 * @module memory/storage/fact-validity-store
 */
import type { Firestore } from '@google-cloud/firestore';
import { cleanForFirestore } from '../../utils/firestore-utils.js';
import type { PastTransition, ValidityFactRecord } from '../dynamic/fact-validity-transition.js';

/** Under Firestore's 500-op per-batch ceiling. */
export const FACT_VALIDITY_BATCH_LIMIT = 400;
export const FACT_VALIDITY_MAX_FACTS_PER_USER = 500;

export interface ValidityUserProfile {
  exists: boolean;
  erasing: boolean;
  timeZone?: string;
}

export interface FactValidityTransitionStore {
  listUsers: (limit: number) => Promise<string[]>;
  userProfile: (userId: string) => Promise<ValidityUserProfile>;
  facts: (userId: string) => Promise<ValidityFactRecord[]>;
  markPast: (userId: string, transitions: readonly PastTransition[]) => Promise<void>;
}

const optionalString = (v: unknown): string | undefined =>
  typeof v === 'string' && v.trim().length > 0 ? v.trim() : undefined;

const OPTIONAL_FACT_FIELDS = [
  'factType',
  'temporalContext',
  'extractedAt',
  'validAt',
  'invalidAt',
  'validityState',
  'pastAt',
  'pastDateLabel',
  'supersededAt',
  'forgottenAt',
  'correctedAt',
] as const;

function mapFactDoc(id: string, raw: Record<string, unknown>): ValidityFactRecord {
  const out: ValidityFactRecord = {
    id,
    entityName: String(raw.entityName ?? ''),
    key: String(raw.key ?? ''),
    value: String(raw.value ?? ''),
  };
  for (const field of OPTIONAL_FACT_FIELDS) {
    const val = raw[field];
    if (typeof val === 'string') out[field] = val;
  }
  return out;
}

export function createFirestoreFactValidityStore(db: Firestore): FactValidityTransitionStore {
  return {
    async listUsers(limit) {
      // IDs only: never read a held user's profile before the MINOR_CARE check.
      const snap = await db.collection('bogle_users').select().limit(limit).get();
      return snap.docs.map((doc) => doc.id);
    },

    async userProfile(userId) {
      const doc = await db.collection('bogle_users').doc(userId).get();
      if (!doc.exists) return { exists: false, erasing: false };
      const data = (doc.data() ?? {}) as Record<string, unknown>;
      const rawPrefs = data.preferences;
      const prefs =
        rawPrefs !== null && typeof rawPrefs === 'object'
          ? (rawPrefs as Record<string, unknown>)
          : {};
      const timeZone = optionalString(prefs.timezone) ?? optionalString(data.timezone);
      return {
        exists: true,
        erasing: data.erasing === true,
        ...(timeZone !== undefined ? { timeZone } : {}),
      };
    },

    async facts(userId) {
      const snap = await db
        .collection('bogle_users')
        .doc(userId)
        .collection('dynamic_facts')
        .limit(FACT_VALIDITY_MAX_FACTS_PER_USER)
        .get();
      return snap.docs.map((doc) =>
        mapFactDoc(doc.id, (doc.data() ?? {}) as Record<string, unknown>)
      );
    },

    async markPast(userId, transitions) {
      if (transitions.length === 0) return;
      const factsCol = db.collection('bogle_users').doc(userId).collection('dynamic_facts');
      for (let i = 0; i < transitions.length; i += FACT_VALIDITY_BATCH_LIMIT) {
        const chunk = transitions.slice(i, i + FACT_VALIDITY_BATCH_LIMIT);
        const batch = db.batch();
        for (const t of chunk) {
          batch.update(
            factsCol.doc(t.id),
            cleanForFirestore({
              validityState: t.validityState,
              pastAt: t.pastAt,
              pastDateLabel: t.pastDateLabel,
            })
          );
        }
        // eslint-disable-next-line no-await-in-loop -- sequential chunks bound concurrent writes
        await batch.commit();
      }
    },
  };
}
