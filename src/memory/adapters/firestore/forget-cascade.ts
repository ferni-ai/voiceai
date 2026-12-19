/**
 * Transactional/batched hard-delete cascade for FORGET_DELETES (#2720, #3682 Step 4).
 *
 * Hard-deletes forgotten records across canonical `facts` (including transitive
 * `derivedFromIds` dependents), `sourceRefs` (`dynamic_facts`/`world_facts`/`extracted_facts`),
 * `summaries`, embeddings (`vectors` + index copies), `open_loops`, and teammate notes
 * (`cross_persona_insights`, `shared_memories`, `teammate_notes`), bumps persisted
 * `forgetGeneration`, and emits strictly zero-PII structured counts.
 *
 * @module memory/adapters/firestore/forget-cascade
 */
import type { DocumentReference, Firestore } from '@google-cloud/firestore';
import { errorFields } from '../../../utils/error-class.js';
import { createLogger } from '../../../utils/safe-logger.js';
import {
  collectMatchedFactIds,
  deletedCascadeRefs,
  docSearchText,
  EMPTY_CASCADE_COUNTS,
  extractSourceRefs,
  type CascadeFactRef,
  type CascadeHardDeleteFn,
  type ForgetCascadeCounts,
} from './forget-cascade-helpers.js';
import { bumpForgetGeneration } from './forgotten-store.js';

export {
  deletedCascadeRefs,
  type CascadeFactRef,
  type CascadeHardDeleteFn,
  type ForgetCascadeCounts,
};

const log = createLogger({ module: 'forget-cascade' });
const BATCH_LIMIT = 400;

type DocEntry = { id: string; data: () => Record<string, unknown>; ref: DocumentReference };

function refPath(ref: DocumentReference): string {
  if (typeof ref.path === 'string' && ref.path) return ref.path;
  const fallback = Reflect.get(ref, '_path');
  return typeof fallback === 'string' && fallback ? fallback : ref.id;
}

async function deleteRefsInBatches(
  db: Firestore,
  refs: readonly DocumentReference[]
): Promise<void> {
  const uniqueByPath = new Map<string, DocumentReference>();
  for (const ref of refs) uniqueByPath.set(refPath(ref), ref);
  const all = [...uniqueByPath.values()];
  for (let i = 0; i < all.length; i += BATCH_LIMIT) {
    const batch = db.batch();
    for (const ref of all.slice(i, i + BATCH_LIMIT)) batch.delete(ref);
    await batch.commit();
  }
}

/**
 * A cascade step: a read that decides what is deleted, or an index removal. A
 * failure is logged by its class only and thrown, so the forget is not
 * reported done while copies remain.
 */
async function cascadeStep<T>(step: string, run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    log.warn(
      { event: 'FORGET_HARD_DELETE_FAILED', step, ...errorFields(error) },
      'Forget cascade step failed'
    );
    throw error;
  }
}

async function readCollection(col: ReturnType<Firestore['collection']>): Promise<DocEntry[]> {
  const snap = await cascadeStep(col.id, async () => col.get());
  return snap.docs.map((d) => ({
    id: d.id,
    data: () => (d.data() ?? {}) as Record<string, unknown>,
    ref: d.ref,
  }));
}

async function removeVectorIndexCopies(
  userId: string,
  factIds: readonly string[],
  summaryIds: readonly string[],
  openLoopIds: readonly string[]
): Promise<void> {
  if (factIds.length === 0 && summaryIds.length === 0 && openLoopIds.length === 0) return;
  const [{ removeConversationDocument }, { removeIndexedMemory }] = await Promise.all([
    import('../../retrieval/conversation-index.js'),
    import('../../retrieval/semantic-memory-search.js'),
  ]);
  for (const id of factIds) {
    await removeConversationDocument(`fact_${id}`);
    await removeIndexedMemory('fact', `fact_${userId}_${id}`);
  }
  for (const id of summaryIds) await removeConversationDocument(`conversation_summary_${id}`);
  for (const id of openLoopIds) await removeConversationDocument(`open_loop_${id}`);
}

async function collectMatchingCollection(
  col: ReturnType<Firestore['collection']>,
  about: (text: string) => boolean,
  toDelete: DocumentReference[],
  deletedSourceIds: Set<string>,
  idsOut?: string[],
  skipKeys?: ReadonlySet<string>,
  skipPrefix?: string
): Promise<number> {
  let count = 0;
  for (const doc of await readCollection(col)) {
    if (skipKeys && skipPrefix && skipKeys.has(`${skipPrefix}:${doc.id}`)) continue;
    if (!about(docSearchText(doc.data()))) continue;
    toDelete.push(doc.ref);
    deletedSourceIds.add(doc.id);
    idsOut?.push(doc.id);
    count++;
  }
  return count;
}

async function collectVectorDeletes(
  db: Firestore,
  userId: string,
  about: (text: string) => boolean,
  deletedSourceIds: ReadonlySet<string>,
  toDelete: DocumentReference[]
): Promise<number> {
  let count = 0;
  const idList = [...deletedSourceIds];
  for (const colName of ['vectors', 'memory_vectors'] as const) {
    const snap = await cascadeStep(colName, async () =>
      db.collection(colName).where('metadata.userId', '==', userId).get()
    );
    for (const doc of snap.docs) {
      const data = (doc.data() ?? {}) as Record<string, unknown>;
      const meta =
        data.metadata && typeof data.metadata === 'object'
          ? (data.metadata as Record<string, unknown>)
          : {};
      const linked = [doc.id, meta.sourceId, meta.factId, meta.summaryId, meta.openLoopId].some(
        (v) => typeof v === 'string' && idList.some((id) => v === id || v.endsWith(`_${id}`))
      );
      if (linked || about(docSearchText(data))) {
        toDelete.push(doc.ref);
        count++;
      }
    }
  }
  return count;
}

const SECONDARY_USER_COLLECTIONS = [
  'unified_memories',
  'memories',
  'consolidated_memories',
  'promoted_entities',
  'emotional_arcs',
  'topic_patterns',
  'memory_capsules',
  'ontology_entities',
  'ontology_edges',
  'ontology_hyperedges',
  'ontology_topics',
  'ontology_predictions',
  'ontology_concepts',
] as const;

const sourceRefDocs = (
  bogleUser: DocumentReference,
  entries: ReadonlyArray<readonly [string, string]>
): DocumentReference[] => entries.map(([col, id]) => bogleUser.collection(col).doc(id));

/** Index copies go first: if a later step fails, a retry still finds the records naming them. */
async function removeIndexCopiesFirst(
  userId: string,
  factIds: ReadonlySet<string>,
  summaryIds: string[],
  openLoopIds: string[]
): Promise<void> {
  await cascadeStep('index', async () =>
    removeVectorIndexCopies(userId, [...factIds], summaryIds, openLoopIds)
  );
}

/** Hard-deletes all records matching `about` plus sourceRefs & derived dependents. */
export async function runForgetHardDeleteCascade(
  db: Firestore | null,
  userId: string,
  about: (text: string) => boolean,
  alreadyDeletedFactRefs: readonly CascadeFactRef[] = [],
  preservedFactRefs: readonly CascadeFactRef[] = []
): Promise<ForgetCascadeCounts> {
  if (!db) return EMPTY_CASCADE_COUNTS;
  const bogleUser = db.collection('bogle_users').doc(userId);
  const rootUser = db.collection('users').doc(userId);
  const toDelete: DocumentReference[] = [];
  const deletedSourceIds = new Set<string>();
  const deletedDynamicFactIds = new Set<string>();
  const deletedSummaryIds: string[] = [];
  const deletedOpenLoopIds: string[] = [];
  const skipSourceRefKeys = new Set([
    ...alreadyDeletedFactRefs.map((ref) => `${ref.collection}:${ref.id}`),
    ...preservedFactRefs.map((ref) => `${ref.collection}:${ref.id}`),
  ]);

  const canonicalDocs = await readCollection(bogleUser.collection('facts'));
  const matchedFactIds = collectMatchedFactIds(canonicalDocs, about, alreadyDeletedFactRefs);
  const sourceRefKeys = new Set<string>();
  let facts = 0;
  for (const doc of canonicalDocs) {
    if (!matchedFactIds.has(doc.id) || skipSourceRefKeys.has(`facts:${doc.id}`)) continue;
    toDelete.push(doc.ref);
    deletedSourceIds.add(doc.id);
    facts++;
    for (const sr of extractSourceRefs(doc.data())) sourceRefKeys.add(`${sr.collection}:${sr.id}`);
  }
  for (const ref of alreadyDeletedFactRefs) {
    // Already deleted by deleteFacts (which already cleaned dynamic_facts index copies).
    // Keep their ids for Firestore vector cleanup and follow any linked sourceRefs.
    deletedSourceIds.add(ref.id);
    for (const sr of extractSourceRefs(ref.data)) sourceRefKeys.add(`${sr.collection}:${sr.id}`);
  }
  const parsedSourceRefs = [...sourceRefKeys]
    .filter((key) => !skipSourceRefKeys.has(key))
    .map((e): readonly [string, string] => {
      const idx = e.indexOf(':');
      return [e.slice(0, idx), e.slice(idx + 1)];
    });
  for (const [col, id] of parsedSourceRefs) {
    deletedSourceIds.add(id);
    if (col === 'dynamic_facts') deletedDynamicFactIds.add(id);
  }
  toDelete.push(...sourceRefDocs(bogleUser, parsedSourceRefs));
  const sourceRefs = parsedSourceRefs.length;

  const worldFacts = await collectMatchingCollection(
    bogleUser.collection('world_facts'),
    about,
    toDelete,
    deletedSourceIds,
    undefined,
    sourceRefKeys,
    'world_facts'
  );
  const summaries = await collectMatchingCollection(
    bogleUser.collection('summaries'),
    about,
    toDelete,
    deletedSourceIds,
    deletedSummaryIds
  );
  const openLoops = await collectMatchingCollection(
    bogleUser.collection('open_loops'),
    about,
    toDelete,
    deletedSourceIds,
    deletedOpenLoopIds
  );
  let teammateNotes = 0;
  for (const col of [
    rootUser.collection('cross_persona_insights'),
    rootUser.collection('shared_memories'),
    bogleUser.collection('cross_persona_insights'),
    bogleUser.collection('teammate_notes'),
  ])
    teammateNotes += await collectMatchingCollection(col, about, toDelete, deletedSourceIds);
  let secondaryStores = 0;
  for (const colName of SECONDARY_USER_COLLECTIONS) {
    secondaryStores += await collectMatchingCollection(
      bogleUser.collection(colName),
      about,
      toDelete,
      deletedSourceIds
    );
  }
  secondaryStores += await collectMatchingCollection(
    db.collection('entity_store').doc(userId).collection('entities'),
    about,
    toDelete,
    deletedSourceIds
  );
  const embeddings = await collectVectorDeletes(db, userId, about, deletedSourceIds, toDelete);

  await removeIndexCopiesFirst(
    userId,
    deletedDynamicFactIds,
    deletedSummaryIds,
    deletedOpenLoopIds
  );
  if (toDelete.length > 0) await deleteRefsInBatches(db, toDelete);

  const counts: ForgetCascadeCounts = {
    facts,
    sourceRefs,
    worldFacts,
    summaries,
    embeddings,
    openLoops,
    teammateNotes,
    secondaryStores,
  };
  if (
    facts +
      sourceRefs +
      worldFacts +
      summaries +
      embeddings +
      openLoops +
      teammateNotes +
      secondaryStores >
    0
  ) {
    await bumpForgetGeneration(db, userId);
  }
  log.info(
    { event: 'FORGET_HARD_DELETE_CASCADE', ...counts },
    'Forget hard-delete cascade completed'
  );
  return counts;
}
