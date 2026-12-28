/**
 * Takes back the one store's copy of a fact the caller took back somewhere else.
 *
 * An in-call correction and a closed world fact mark only the document they were read
 * from, and a denial marks the claims its words match. Recall reads the claims in
 * bogle_users/{uid}/facts (MEMORY_ONE_STORE=on), so a claim made from a marked document
 * would still be served. A forget or correction made in the app does the same in its own
 * batch (memory-control-store.ts); a forget by topic is covered by the forgotten topics.
 *
 * @module memory/storage/withdraw-from-one-store
 */
import { cleanForFirestore, getFirestoreDb } from '../../utils/firestore-utils.js';
import { errorFields } from '../../utils/error-class.js';
import { createLogger } from '../../utils/safe-logger.js';
import { bumpForgetGeneration } from '../adapters/firestore/forgotten-store.js';
import {
  canonicalForgetPatch,
  findMatchingCanonicalDocsInCollection,
} from './canonical-fact-sync.js';

const log = createLogger({ module: 'WithdrawFromOneStore' });
/** Writes per batch (Firestore takes 500). */
const BATCH = 400;

/**
 * A world fact also makes a claim for who the person is ("Maya is your sister"). That one
 * stands when only the fact was corrected, or when another fact says it too.
 */
function relationStands(
  claim: Record<string, unknown>,
  taken: ReadonlySet<string>,
  corrected: boolean
): boolean {
  if (claim.attribute !== 'relation') return false;
  const refs = Array.isArray(claim.sourceRefs) ? claim.sourceRefs : [];
  return corrected || refs.some((r) => !taken.has(String(r)));
}

/**
 * Retracts every claim made from these documents. Never throws: the document the caller
 * took back is already marked, and that mark must stand when the copy can't be reached.
 */
export async function withdrawFromOneStore(
  userId: string,
  collection: string,
  ids: readonly string[],
  at: string,
  /** A new value replaces them; what else they say about the person still holds. */
  corrected = false
): Promise<void> {
  const db = getFirestoreDb();
  if (!db || ids.length === 0) return;
  try {
    const user = db.collection('bogle_users').doc(userId);
    const claims = user.collection('facts');
    // Read as they are stored: a claim without a source ref is matched by subject and value
    const entries = await Promise.all(
      ids.map(async (id) => {
        const doc = await user.collection(collection).doc(id).get();
        return { id, collection, data: doc.data() ?? {} };
      })
    );
    const found = await findMatchingCanonicalDocsInCollection(claims, entries);
    const taken = new Set(ids.map((id) => `${collection}:${id}`));
    const matches =
      collection === 'world_facts'
        ? found.matches.filter((c) => !relationStands(c.data, taken, corrected))
        : found.matches;
    for (let i = 0; i < matches.length; i += BATCH) {
      const batch = db.batch();
      for (const c of matches.slice(i, i + BATCH)) {
        batch.update(claims.doc(c.id), cleanForFirestore(canonicalForgetPatch(c.data, at)));
      }
      // eslint-disable-next-line no-await-in-loop -- one batch at a time
      await batch.commit();
    }
    if (matches.length > 0) await bumpForgetGeneration(db, userId);
    if (!found.complete)
      log.warn({ withdrawn: matches.length }, 'One-store scan hit its cap; copies may remain');
  } catch (error) {
    log.warn(errorFields(error), 'Could not withdraw the one-store copy of a fact');
  }
}
