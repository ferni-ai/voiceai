/**
 * Per-User Firestore Store for Beyond-Frontier Nightly Inputs
 *
 * Persists validated MRT decision records (#5521) and Life Pareto plans (#5520)
 * under `bogle_users/{uid}/frontier_cognitive/nightly_inputs` (covered by
 * recursive `bogle_users/{uid}` account erasure) so the scheduled nightly
 * `runNightlyBeyondStackBatch` job reads real per-user data in production.
 *
 * @module services/cognitive-loop/nightly-inputs-store
 */

import type { Firestore } from '@google-cloud/firestore';
import type { MrtDecisionRecord } from '../causal-mrt/index.js';
import type { LifeParetoInput } from '../life-pareto/index.js';
import { cleanForFirestore, getFirestoreDb } from '../../utils/firestore-utils.js';
import { createLogger } from '../../utils/safe-logger.js';
import { isValidUserId } from './cognitive-store.js';

const log = createLogger({ module: 'NightlyInputsStore' });
const ROOT_COLLECTION = 'bogle_users';
const SUB_COLLECTION = 'frontier_cognitive';
const DOC_ID = 'nightly_inputs';
const MAX_MRT_RECORDS = 128;

interface NightlyBeyondInputsPatch {
  readonly mrtRecords?: readonly MrtDecisionRecord[];
  readonly paretoInput?: LifeParetoInput;
}

/** Each input comes back with its own save time: saving one input never refreshes the other. */
interface NightlyBeyondInputs {
  readonly mrt?: { readonly records: readonly MrtDecisionRecord[]; readonly savedAtIso: string };
  readonly pareto?: { readonly input: LifeParetoInput; readonly savedAtIso: string };
}

/**
 * Merges per-user MRT decision records and/or Life Pareto plans into
 * `bogle_users/{uid}/frontier_cognitive/nightly_inputs`.
 */
export async function saveNightlyBeyondInputs(
  userId: string,
  patch: NightlyBeyondInputsPatch,
  dbOverride?: Firestore | null
): Promise<boolean> {
  if (!isValidUserId(userId)) return false;
  const db = dbOverride === undefined ? getFirestoreDb() : dbOverride;
  if (!db) return false;

  const updatedAtIso = new Date().toISOString();
  const payload: Record<string, unknown> = {};
  if (patch.mrtRecords !== undefined) {
    payload.mrtRecords = patch.mrtRecords.slice(-MAX_MRT_RECORDS);
    payload.mrtSavedAtIso = updatedAtIso;
  }
  if (patch.paretoInput !== undefined) {
    payload.paretoInput = patch.paretoInput;
    payload.paretoSavedAtIso = updatedAtIso;
  }

  try {
    const userRef = db.collection(ROOT_COLLECTION).doc(userId);
    await userRef
      .collection(SUB_COLLECTION)
      .doc(DOC_ID)
      .set(cleanForFirestore(payload), { merge: true });
    // Single-field index marker on bogle_users/{uid} so runNightlyBeyondStackBatch
    // queries only users with stored nightly_inputs (no custom composite index).
    await userRef.set(cleanForFirestore({ frontierNightlyInputsUpdatedAtIso: updatedAtIso }), {
      merge: true,
    });
    return true;
  } catch (err) {
    log.warn(
      { userId, error: err instanceof Error ? err.message : 'unknown' },
      'Failed to save nightly beyond-frontier inputs'
    );
    return false;
  }
}

/**
 * Reads persisted per-user MRT decision records and Life Pareto plan for
 * `runNightlyBeyondStackBatch`, each with its own save time. An input with no
 * readable save time is left out. Returns `null` when absent or unavailable.
 */
export async function loadNightlyBeyondInputs(
  userId: string,
  dbOverride?: Firestore | null
): Promise<NightlyBeyondInputs | null> {
  if (!isValidUserId(userId)) return null;
  const db = dbOverride === undefined ? getFirestoreDb() : dbOverride;
  if (!db) return null;

  try {
    const snap = await db
      .collection(ROOT_COLLECTION)
      .doc(userId)
      .collection(SUB_COLLECTION)
      .doc(DOC_ID)
      .get();
    if (!snap.exists) return null;
    const raw = snap.data();
    if (!raw || typeof raw !== 'object') return null;
    const rec = raw as Record<string, unknown>;
    return {
      ...(Array.isArray(rec.mrtRecords) && typeof rec.mrtSavedAtIso === 'string'
        ? {
            mrt: {
              records: rec.mrtRecords as readonly MrtDecisionRecord[],
              savedAtIso: rec.mrtSavedAtIso,
            },
          }
        : {}),
      ...(typeof rec.paretoInput === 'object' &&
      rec.paretoInput !== null &&
      typeof rec.paretoSavedAtIso === 'string'
        ? {
            pareto: {
              input: rec.paretoInput as LifeParetoInput,
              savedAtIso: rec.paretoSavedAtIso,
            },
          }
        : {}),
    };
  } catch (err) {
    log.warn(
      { userId, error: err instanceof Error ? err.message : 'unknown' },
      'Failed to load nightly beyond-frontier inputs'
    );
    return null;
  }
}
