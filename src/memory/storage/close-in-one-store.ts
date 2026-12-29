/**
 * Closes the one store's copy of a fact a newer fact has replaced.
 *
 * After a call, supersession (memory/dynamic/fact-supersession.ts) marks the older
 * dynamic_facts document. The one store closes a peer by itself only for the same subject
 * and an attribute with one value at a time, such as a city; a plan or a preference stays
 * open beside the new one, and recall (MEMORY_ONE_STORE=on) would still say it.
 *
 * Closed is not withdrawn (withdraw-from-one-store.ts): it was true once, so it is kept as
 * history and "what was I training for before?" still finds it.
 *
 * @module memory/storage/close-in-one-store
 */
import { cleanForFirestore, getFirestoreDb } from '../../utils/firestore-utils.js';
import { errorFields } from '../../utils/error-class.js';
import { createLogger } from '../../utils/safe-logger.js';
import { FACT_VERSION, normalizeValue, toClaim, type OntologyClaim } from '../facts/fact.js';
import { mapDynamicFact } from '../writer/facts-dual-write.js';
import { findMatchingCanonicalDocsInCollection } from './canonical-fact-sync.js';

const log = createLogger({ module: 'CloseInOneStore' });
/** Writes per batch (Firestore takes 500). */
const BATCH = 400;

/** An older dynamic fact a newer one replaced, and when it stopped being true, if known. */
export interface ReplacedFact {
  readonly id: string;
  readonly invalidAt?: string;
}

type Data = Record<string, unknown>;

/** True when the dual write would store this document as this claim. */
function saysTheSame(claim: OntologyClaim, doc: Data, id: string): boolean {
  const mapped = mapDynamicFact(doc, '', id);
  if (mapped.op === 'noop') return false;
  const { subjectId, attribute, value } = mapped.proposal;
  return (
    claim.subjectId === subjectId &&
    claim.attribute === attribute &&
    claim.value === normalizeValue(attribute, value)
  );
}

/**
 * The replaced fact this open claim was made from, or undefined when it still stands. The
 * claim's sources decide: with any source that was not replaced, it is still true. A claim
 * that lost its sources (v1 documents keep none) must have the same subject, attribute and
 * value: a value alone would take "plays: piano" for "wants to learn: piano".
 */
function replacedSource(
  claim: OntologyClaim,
  replaced: ReadonlyMap<string, ReplacedFact>,
  docs: ReadonlyMap<string, Data>
): ReplacedFact | undefined {
  if (claim.retiredAt !== null || claim.validTo !== null) return undefined;
  if (claim.sourceRefs.length > 0) {
    const from = claim.sourceRefs.map((ref) => replaced.get(ref));
    return from.every((r) => r !== undefined) ? from[0] : undefined;
  }
  return [...replaced.values()].find((r) => saysTheSame(claim, docs.get(r.id) ?? {}, r.id));
}

/**
 * Closes every open claim made only from these replaced facts. Never throws: the
 * dynamic_facts marks are already written and stand when the copy can't be reached.
 */
export async function closeInOneStore(
  userId: string,
  facts: readonly ReplacedFact[],
  at: string
): Promise<void> {
  const db = getFirestoreDb();
  if (!db || facts.length === 0) return;
  try {
    const user = db.collection('bogle_users').doc(userId);
    const claims = user.collection('facts');
    const entries = await Promise.all(
      facts.map(async ({ id }) => {
        const doc = await user.collection('dynamic_facts').doc(id).get();
        return { id, data: doc.data() ?? {} };
      })
    );
    const docs = new Map(entries.map((e) => [e.id, e.data]));
    const replaced = new Map(facts.map((f) => [`dynamic_facts:${f.id}`, f]));
    const { matches, complete } = await findMatchingCanonicalDocsInCollection(claims, entries);
    const toClose = matches.flatMap(({ id, data }) => {
      const claim = toClaim(id, data);
      const source = claim && replacedSource(claim, replaced, docs);
      if (!source) return [];
      const closed = { validTo: source.invalidAt ?? at, retiredAt: at };
      // A v1 document has no epistemicState and is unreadable with one
      return [
        {
          id,
          patch: data.v === FACT_VERSION ? { ...closed, epistemicState: 'superseded' } : closed,
        },
      ];
    });
    for (let i = 0; i < toClose.length; i += BATCH) {
      const batch = db.batch();
      for (const c of toClose.slice(i, i + BATCH)) {
        batch.update(claims.doc(c.id), cleanForFirestore(c.patch));
      }
      // eslint-disable-next-line no-await-in-loop -- one batch at a time
      await batch.commit();
    }
    log.info({ replaced: facts.length, closed: toClose.length }, 'Closed one-store copies');
    if (!complete)
      log.warn({ closed: toClose.length }, 'One-store scan hit its cap; copies may remain open');
  } catch (error) {
    log.warn(errorFields(error), 'Could not close the one-store copy of a replaced fact');
  }
}
