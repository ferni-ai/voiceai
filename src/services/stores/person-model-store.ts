/**
 * The call sheet's store (call-sheet plan, M2): bogle_users/{uid}/person_model/current, and
 * prev, the copy it replaced. savePersonModel is its only writer. The loader reads one
 * person's own stores, bounded; facts go through the recall loader (forget marks, low
 * confidence, and canonical `facts` when MEMORY_ONE_STORE=on). Reads verify persisted
 * forgetGeneration (failing closed on bump or unreadable state) and optional STALE_DAYS.
 *
 * @module services/stores/person-model-store
 */
import type { Firestore, Query } from '@google-cloud/firestore';
import type { Env } from '../../config/env-flag.js';
import {
  PERSON_MODEL_VERSION,
  type PersonModel,
  type PersonModelInputs,
} from '../../intelligence/person-model/index.js';
import {
  firestoreForgottenStore,
  parseTopics,
} from '../../memory/adapters/firestore/forgotten-store.js';
import {
  memoryOneStoreMode,
  type RawCanonicalFactDoc,
} from '../../memory/recall/one-store-reader.js';
import { loadRecallSnapshot } from '../../memory/recall/session-recall.js';
import { isErasedOrErasing } from '../../utils/erasing-mark.js';
import { createLogger } from '../../utils/safe-logger.js';

const log = createLogger({ module: 'person-model-store' });

/** Sheets older than this missed two+ nightly runs and are rejected by freshness guards. */
export const PERSON_MODEL_STALE_DAYS = 3;
const DAY_MS = 86_400_000;

/** The model as stored: the build, rendered, and the hash of the inputs it was built from. */
export type StoredPersonModel = PersonModel & { inputHash: string };

interface ReadPersonModelOptions {
  /** When set, enforces PERSON_MODEL_STALE_DAYS against this instant. */
  readonly now?: Date;
  readonly staleDays?: number;
}

const UID = /^[\w:.@+-]{1,200}$/;
const userDoc = (db: Firestore, uid: string) => {
  if (!UID.test(uid)) throw new Error('person model: refusing an invalid user id');
  return db.collection('bogle_users').doc(uid);
};
const sheet = (db: Firestore, uid: string, id: 'current' | 'prev') =>
  userDoc(db, uid).collection('person_model').doc(id);
const forgottenDoc = (db: Firestore, uid: string) =>
  userDoc(db, uid).collection('memory_state').doc('forgotten');

const isValidGeneration = (v: unknown): v is number =>
  typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;

function persistedGenerationFromData(data: Record<string, unknown> | undefined): number | null {
  if (data === undefined) return 0;
  if (parseTopics(data.topics) === null) return null;
  if (data.generation === undefined) return 0;
  return isValidGeneration(data.generation) ? data.generation : null;
}

async function readPersistedForgetGeneration(db: Firestore, uid: string): Promise<number | null> {
  try {
    const snap = await forgottenDoc(db, uid).get();
    return persistedGenerationFromData(snap.exists ? snap.data() : undefined);
  } catch (error) {
    const errorName = error instanceof Error ? error.name : 'unknown';
    log.warn(
      { event: 'PERSON_MODEL_STORE_FORGOTTEN_ERROR', errorName },
      'PERSON_MODEL_STORE_FORGOTTEN_ERROR'
    );
    return null;
  }
}

function isValidStoredShape(data: Record<string, unknown> | undefined, uid: string): boolean {
  return (
    data?.v === PERSON_MODEL_VERSION &&
    data.userId === uid &&
    typeof data.inputHash === 'string' &&
    typeof data.builtAt === 'string' &&
    Number.isFinite(Date.parse(data.builtAt)) &&
    isValidGeneration(data.forgetGeneration)
  );
}

function isFreshEnough(builtAt: string, now: Date, staleDays: number): boolean {
  const age = now.getTime() - Date.parse(builtAt);
  return age >= 0 && age < staleDays * DAY_MS;
}

/**
 * The stored current model, or null when missing, malformed, invalidated by a persisted
 * forgetGeneration bump (or unreadable memory_state/forgotten), or past STALE_DAYS (when
 * `opts.now` is provided).
 */
export async function readPersonModel(
  db: Firestore,
  uid: string,
  opts: ReadPersonModelOptions = {}
): Promise<StoredPersonModel | null> {
  const [snap, persistedGen] = await Promise.all([
    sheet(db, uid, 'current').get(),
    readPersistedForgetGeneration(db, uid),
  ]);
  const data = snap.data();
  if (!isValidStoredShape(data, uid)) return null;
  const stored = data as StoredPersonModel;
  if (persistedGen === null) {
    log.warn(
      { event: 'PERSON_MODEL_STORE_READ', outcome: 'forgotten_unreadable' },
      'PERSON_MODEL_STORE_READ'
    );
    return null;
  }
  if (persistedGen > stored.forgetGeneration) {
    log.info(
      {
        event: 'PERSON_MODEL_STORE_READ',
        outcome: 'forgotten_since_build',
        persistedGen,
        sheetGen: stored.forgetGeneration,
      },
      'PERSON_MODEL_STORE_READ'
    );
    return null;
  }
  if (opts.now !== undefined) {
    const staleDays = opts.staleDays ?? PERSON_MODEL_STALE_DAYS;
    if (!isFreshEnough(stored.builtAt, opts.now, staleDays)) {
      log.info({ event: 'PERSON_MODEL_STORE_READ', outcome: 'stale' }, 'PERSON_MODEL_STORE_READ');
      return null;
    }
  }
  return stored;
}

/**
 * Stores `model` as current, moving the old current to prev, in one transaction.
 * Writes nothing ('unchanged') when the stored current was built from the same inputs,
 * ('erased') when the record is gone or erasing, or ('stale') when persisted
 * memory_state/forgotten is unreadable or advanced past `model.forgetGeneration`.
 */
export async function savePersonModel(
  db: Firestore,
  uid: string,
  model: PersonModel,
  inputHash: string
): Promise<'written' | 'unchanged' | 'erased' | 'stale'> {
  const current = sheet(db, uid, 'current');
  const prev = sheet(db, uid, 'prev');
  const forgotten = forgottenDoc(db, uid);
  return db.runTransaction(async (tx) => {
    const [record, stored, forgottenSnap] = await Promise.all([
      tx.get(userDoc(db, uid)),
      tx.get(current),
      tx.get(forgotten),
    ]);
    if (isErasedOrErasing(record)) return 'erased';
    const liveGen = persistedGenerationFromData(
      forgottenSnap.exists ? forgottenSnap.data() : undefined
    );
    if (
      liveGen === null ||
      !isValidGeneration(model.forgetGeneration) ||
      liveGen > model.forgetGeneration
    ) {
      log.info({ event: 'PERSON_MODEL_STORE_SAVE', outcome: 'stale' }, 'PERSON_MODEL_STORE_SAVE');
      return 'stale';
    }
    const old = stored.data();
    if (old?.inputHash === inputHash) return 'unchanged';
    if (old) tx.set(prev, old);
    tx.set(current, { ...model, inputHash } satisfies StoredPersonModel);
    return 'written';
  });
}

type Docs = Array<Record<string, unknown>>;
const docsOf = async (q: Query): Promise<Docs> => (await q.get()).docs.map((d) => d.data());
const canonicalDocsOf = async (q: Query): Promise<RawCanonicalFactDoc[]> =>
  (await q.get()).docs.map((d) => ({ id: d.id, data: d.data() }));
const text = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v : null);

/**
 * One person's latest call summaries (the build keeps up to 180 days), newest first, for the weekly
 * patterns-across-months section (PERSON_MODEL_MONTH_PATTERNS). Bounded at 250 calls.
 */
export async function loadMonthSummaries(db: Firestore, uid: string): Promise<Docs> {
  // Newest 250 by timestamp; the build keeps only the last MONTH_PATTERN_DAYS, so a
  // timestamp stored in another shape is not silently dropped by a string range here.
  return docsOf(userDoc(db, uid).collection('summaries').orderBy('timestamp', 'desc').limit(250));
}

/**
 * Everything the build reads for one person, or null when their record is gone or being
 * erased. Throws when a store can't be read, so a half-read person is never built.
 * Reads canonical `bogle_users/{uid}/facts` when MEMORY_ONE_STORE=on; byte-identical to
 * legacy `dynamic_facts` when MEMORY_ONE_STORE=off.
 */
export async function loadPersonModelInputs(
  db: Firestore,
  uid: string,
  env: Env = process.env
): Promise<PersonModelInputs | null> {
  const user = userDoc(db, uid);
  const profile = await user.get();
  if (isErasedOrErasing(profile)) return null;
  const root = profile.data() ?? {};
  const prefs = (root.preferences ?? {}) as Record<string, unknown>;
  const sub = (name: string) => user.collection(name);
  const oneStoreMode = memoryOneStoreMode(env);
  const useCanonical = oneStoreMode === 'on';
  const useShadow = oneStoreMode === 'shadow';
  const [summaries, temporalSnapshots, rawFacts, rawCanonicalFacts, forgotten, ...rest] =
    await Promise.all([
      docsOf(sub('summaries').orderBy('timestamp', 'desc').limit(30)),
      docsOf(sub('temporal_snapshots').orderBy('timestamp', 'desc').limit(300)),
      useCanonical
        ? Promise.resolve<Docs>([])
        : docsOf(sub('dynamic_facts').orderBy('extractedAt', 'desc').limit(300)),
      useCanonical || useShadow
        ? canonicalDocsOf(sub('facts').limit(500))
        : Promise.resolve<RawCanonicalFactDoc[]>([]),
      firestoreForgottenStore(db).readForgotten(uid),
      ...[
        'relationship_network',
        'commitments',
        'ferni_commitments',
        'follow_through',
        'world_facts',
        'topic_patterns',
      ].map((name) => docsOf(sub(name).limit(200))),
    ]);
  const [relationshipNetwork, commitments, ferniCommitments, followThrough, worldFacts, topics] =
    rest;
  const { facts } = await loadRecallSnapshot(
    {
      facts: async () => rawFacts,
      ...(useCanonical || useShadow ? { canonicalFacts: async () => rawCanonicalFacts } : {}),
      summaries: async () => [],
      forgotten: async () => forgotten.topics,
    },
    uid,
    undefined,
    env
  );
  if (useCanonical) {
    log.info(
      {
        event: 'PERSON_MODEL_CANONICAL_FACTS_LOADED',
        rawCount: rawCanonicalFacts.length,
        recalledCount: facts.length,
        forgetGeneration: forgotten.generation,
      },
      'PERSON_MODEL_CANONICAL_FACTS_LOADED'
    );
  }
  return {
    userId: uid,
    timezone: text(prefs.timezone) ?? text(root.timezone),
    summaries,
    temporalSnapshots,
    facts,
    ...(useCanonical ? { factsSource: 'facts' as const } : {}),
    relationshipNetwork,
    familyMembers: Array.isArray(root.familyMembers) ? (root.familyMembers as Docs) : [],
    commitments,
    ferniCommitments,
    followThrough,
    worldFacts,
    topicPatterns: topics,
    forgotten: forgotten.topics,
    forgetGeneration: forgotten.generation,
  };
}
