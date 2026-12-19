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

interface NightlyBeyondInputsDoc {
  readonly mrtRecords?: readonly MrtDecisionRecord[];
  readonly paretoInput?: LifeParetoInput;
  readonly updatedAtIso?: string;
}

/**
 * Merges per-user MRT decision records and/or Life Pareto plans into
 * `bogle_users/{uid}/frontier_cognitive/nightly_inputs`.
 */
export async function saveNightlyBeyondInputs(
  userId: string,
  patch: Pick<NightlyBeyondInputsDoc, 'mrtRecords' | 'paretoInput'>,
  dbOverride?: Firestore | null
): Promise<boolean> {
  if (!isValidUserId(userId)) return false;
  const db = dbOverride === undefined ? getFirestoreDb() : dbOverride;
  if (!db) return false;

  const updatedAtIso = new Date().toISOString();
  const payload: Record<string, unknown> = {
    updatedAtIso,
  };
  if (patch.mrtRecords !== undefined) {
    payload.mrtRecords = patch.mrtRecords.slice(-MAX_MRT_RECORDS);
  }
  if (patch.paretoInput !== undefined) {
    payload.paretoInput = patch.paretoInput;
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
 * `runNightlyBeyondStackBatch`. Returns `null` when absent or unavailable.
 */
export async function loadNightlyBeyondInputs(
  userId: string,
  dbOverride?: Firestore | null
): Promise<NightlyBeyondInputsDoc | null> {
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
      ...(Array.isArray(rec.mrtRecords)
        ? { mrtRecords: rec.mrtRecords as readonly MrtDecisionRecord[] }
        : {}),
      ...(rec.paretoInput && typeof rec.paretoInput === 'object'
        ? { paretoInput: rec.paretoInput as LifeParetoInput }
        : {}),
      ...(typeof rec.updatedAtIso === 'string' ? { updatedAtIso: rec.updatedAtIso } : {}),
    };
  } catch (err) {
    log.warn(
      { userId, error: err instanceof Error ? err.message : 'unknown' },
      'Failed to load nightly beyond-frontier inputs'
    );
    return null;
  }
}
