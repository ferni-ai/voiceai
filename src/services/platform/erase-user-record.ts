/**
 * Erase everything Firestore keeps for a user: both records (bogle_users/{userId},
 * where the voice agent keeps what it knows, and users/{userId}, where the app keeps
 * the calendar, journal, routines and practices), every subcollection under them, and
 * every store kept elsewhere for the person (user-stores.ts, the list the export reads).
 *
 * Account deletion used to skip this: its "profile" step deleted from the UI
 * server's in-memory store, so the whole record survived a "delete my account"
 * that reported success. Verified in the Firestore emulator on 2026-10-06: 0 of
 * 91 seeded documents removed. On 2026-10-12 users/{uid}, user_seeds and
 * contact_relationships still survived, because only bogle_users was erased.
 *
 * @module services/platform/erase-user-record
 */

import { erasingMark } from '../../utils/erasing-mark.js';
import { invalidateAccount } from '../identity/token-revocation.js';
import { getAdminFirestore } from '../../utils/firebase-admin-app.js';
import { ensureFirebaseAdmin } from '../identity/firebase-auth.js';
import { flagOn } from '../../config/env-flag.js';
import { createLogger } from '../../utils/safe-logger.js';
import { queueBqErasure } from '../analytics/bq-erasure.js';
import { clearDurableAppointmentsCache } from '../stores/appointments-store.js';
import { clearDurableProjectsCache } from '../stores/projects-store.js';
import { KEYED_STORES, type KeyedStore } from './erase-other-keys.js';
import {
  gatherErasureKeys,
  keepStripeCustomersForCleanup,
  type ErasureKeys,
} from './erasure-keys.js';
import { erasureErrorCode } from './erasure-step.js';
import type { SignInHold } from './erasure-sign-in-hold.js';
import { eraseStore, holdsUser } from './erase-store.js';
import {
  ERASED_STORES,
  storeLabel,
  USER_RECORDS_COLLECTION,
  type OwnedStore,
} from './user-stores.js';

const log = createLogger({ module: 'erase-user-record' });

export { USER_RECORDS_COLLECTION };

/** gRPC NOT_FOUND: an update of a document that doesn't exist */
const NOT_FOUND = 5;

/**
 * Subcollections under `bogle_users/{uid}/` that are explicitly erased (paged, in phase 0)
 * and verified empty alongside the parent user record: the learned style profile
 * (STYLE_PROFILE_LEARNER) and the ontology and dream-run stores (ONTOLOGY_CORE).
 */
export const ERASED_USER_SUBCOLLECTIONS = [
  'style_profile',
  'ontology_entities',
  'ontology_edges',
  'ontology_hyperedges',
  'ontology_topics',
  'ontology_predictions',
  'ontology_concepts',
  'ontology_snapshots',
  'dream_runs',
] as const;

type Db = FirebaseFirestore.Firestore;

function includesBogleUsersStore(stores: readonly OwnedStore[]): boolean {
  return stores.some((store) => storeLabel(store) === `${USER_RECORDS_COLLECTION}/{uid}`);
}

function userSubcollection(
  db: Db,
  userId: string,
  sub: (typeof ERASED_USER_SUBCOLLECTIONS)[number]
): FirebaseFirestore.CollectionReference | null {
  const userDoc = db.collection(USER_RECORDS_COLLECTION).doc(userId);
  if (typeof userDoc.collection !== 'function') return null;
  const col = userDoc.collection(sub);
  return typeof col.limit === 'function' ? col : null;
}

async function subcollectionHasDocs(
  db: Db,
  userId: string,
  sub: (typeof ERASED_USER_SUBCOLLECTIONS)[number]
): Promise<boolean> {
  const col = userSubcollection(db, userId, sub);
  if (!col) return false;
  return !(await col.limit(1).get()).empty;
}

async function eraseSubcollection(
  db: Db,
  userId: string,
  sub: (typeof ERASED_USER_SUBCOLLECTIONS)[number]
): Promise<void> {
  const col = userSubcollection(db, userId, sub);
  if (!col) return;
  for (let page = 0; page < 1_000; page++) {
    const snap = await col.limit(300).get();
    if (snap.empty) return;
    await Promise.all(snap.docs.map((doc) => db.recursiveDelete(doc.ref)));
  }
}

/**
 * A user id names exactly one document. A '/' would make doc() address a
 * different path (a subcollection, or another user's document), so refuse it.
 */
export function assertErasableUserId(userId: string): void {
  if (!userId || userId.includes('/') || userId === '.' || userId === '..') {
    throw new Error(`Refusing to erase an invalid user id: ${JSON.stringify(userId)}`);
  }
}

/**
 * Privacy-sensitive subcollections under bogle_users/{uid} explicitly verified empty
 * alongside the recursive delete of bogle_users/{uid} (e.g. LIFE_OUTCOME_LEDGER).
 */
const VERIFIED_USER_SUBCOLLECTIONS = ['life_outcomes'] as const;

async function hasVerifiedSubcollectionRemnant(db: Db, userId: string): Promise<boolean> {
  const cols = await db.collection(USER_RECORDS_COLLECTION).doc(userId).listCollections();
  const present = new Set(cols.map((col) => col.id));
  return VERIFIED_USER_SUBCOLLECTIONS.some((sub) => present.has(sub));
}

/** The stores that still hold something for the user (labels from storeLabel); empty means erased */
export async function findUserRecordRemnants(
  db: Db,
  userId: string,
  stores: readonly OwnedStore[] = ERASED_STORES
): Promise<string[]> {
  // A store that can't be read can't be shown to be empty
  const left = await Promise.all(
    stores.map(async (store) => {
      const held = await holdsUser(db, store, userId).catch(() => true);
      if (held) return true;
      if (storeLabel(store) === `${USER_RECORDS_COLLECTION}/{uid}`) {
        return hasVerifiedSubcollectionRemnant(db, userId).catch(() => true);
      }
      return false;
    })
  );
  const remnants = stores.filter((_, i) => left[i]).map(storeLabel);
  if (includesBogleUsersStore(stores)) {
    const subLeft = await Promise.all(
      ERASED_USER_SUBCOLLECTIONS.map((sub) =>
        subcollectionHasDocs(db, userId, sub).catch(() => true)
      )
    );
    for (let i = 0; i < ERASED_USER_SUBCOLLECTIONS.length; i++) {
      if (subLeft[i])
        remnants.push(`${USER_RECORDS_COLLECTION}/{uid}/${ERASED_USER_SUBCOLLECTIONS[i]}`);
    }
  }
  return remnants;
}

interface Job {
  label: string;
  erase: () => Promise<void>;
  /** A store that can't be read can't be shown to be empty */
  remains: () => Promise<boolean>;
}

/**
 * The stores the keys are read from (erasure-keys.ts), erased only once everything
 * else is gone, so a retry after a failure finds the same keys: 1 the access grants
 * (by uid here, by email in erase-other-keys.ts) and the sponsored identities, then 2 the record, whose links (and, for a
 * linked phone profile, whose existence) is how the person's phone profiles are found. The
 * voice household is in tier 1 too: it says whose guest a record is (guest-voiceprint-refs.ts).
 */
const KEY_TIER = new Map([
  ['user_profiles[firebaseUid]', 1],
  ['sponsored_identities[sponsorUserId]', 1],
  ['voice_households[ownerId]', 1],
  [`${USER_RECORDS_COLLECTION}/{uid}`, 2],
]);

/**
 * Erase every job, then check them all; throws naming whatever is left. Logs store
 * labels and error codes only: a Firestore error's message can carry the document
 * path it failed on, which for a phone profile or an email-keyed store is the phone
 * number or the (base64) email.
 */
async function runPhase(jobs: readonly Job[], userId: string): Promise<void> {
  const results = await Promise.allSettled(jobs.map(async (job) => job.erase()));
  const errors = jobs.filter((job, i) => {
    const result = results[i];
    if (result?.status !== 'rejected') return false;
    log.warn(
      { error: erasureErrorCode(result.reason), userId, store: job.label },
      'Store not erased'
    );
    return true;
  });
  const left = await Promise.all(jobs.map(async (job) => job.remains()));
  const stuck = new Set([...errors, ...jobs.filter((_, i) => left[i])].map((job) => job.label));
  if (stuck.size > 0) {
    log.warn({ userId, stores: [...stuck] }, 'User record not fully erased');
    throw new Error(`User record not fully erased: ${[...stuck].join(',')}`);
  }
}

/**
 * Delete every store kept for the user, by uid (user-stores.ts, for the uid and every
 * phone profile that is the same person) and by their other keys (erase-other-keys.ts),
 * then check that nothing is left. Throws when Firestore or Firebase Auth is
 * unreachable or anything survives, so callers never report an erasure that did not
 * happen. Runs in phases, each only once the one before left nothing: everything
 * else, then the linked phone profiles' key stores (tier 1, then their records), then
 * the user's own.
 */
export async function eraseUserRecord(
  userId: string,
  firestore?: Db,
  stores: readonly OwnedStore[] = ERASED_STORES,
  keyed: readonly KeyedStore[] = KEYED_STORES,
  options: EraseOptions = {}
): Promise<void> {
  assertErasableUserId(userId);
  // Outreach and vocal baselines held in memory go before and after the sweep, refused from then on (a live session).
  // Persisted bogle_users/{uid}/vocal_baseline/* documents are erased recursively with bogle_users/{uid} in ERASED_STORES.
  const { eraseUserOutreachData } = await import('../outreach/outreach-intelligence.js');
  const { eraseVocalBaselineForUser } = await import('../stores/vocal-baseline-store.js');
  await eraseUserOutreachData(userId);
  clearDurableAppointmentsCache(userId);
  clearDurableProjectsCache(userId);
  const db = firestore ?? defaultDb();
  await eraseVocalBaselineForUser(userId, null);
  // Gathered first: the sweep erases the records the keys are read from
  const keys = keyed.length > 0 ? await gatherKeys(db, userId, keyed) : null;
  const linked = keys?.linkedUserIds ?? [];
  linked.forEach(assertErasableUserId);
  await Promise.all(linked.map(async (uid) => eraseVocalBaselineForUser(uid, null)));
  // BQ_ERASURE: their BigQuery rows go in a later batch, after the streaming buffer (bq-erasure.ts)
  if (flagOn('BQ_ERASURE')) await queueBqErasure(db, [userId, ...linked]);
  // The records this erasure deletes are marked before anything goes
  const hasBogleUsers = includesBogleUsersStore(stores);
  if (hasBogleUsers) await markErasing(db, [userId, ...linked], options.signIns);
  const subcollectionJobs = (uid: string): Job[] =>
    hasBogleUsers
      ? ERASED_USER_SUBCOLLECTIONS.map((sub) => {
          const base = `${USER_RECORDS_COLLECTION}/{uid}/${sub}`;
          return {
            label: uid === userId ? base : `${base} (linked phone profile)`,
            erase: async () => eraseSubcollection(db, uid, sub),
            remains: async () => subcollectionHasDocs(db, uid, sub).catch(() => true),
          };
        })
      : [];
  const uidJobs = (uid: string, tier: number): Job[] => [
    ...(tier === 0 ? subcollectionJobs(uid) : []),
    ...stores
      .filter((store) => (KEY_TIER.get(storeLabel(store)) ?? 0) === tier)
      .map((store) => ({
        label: uid === userId ? storeLabel(store) : `${storeLabel(store)} (linked phone profile)`,
        erase: async () => eraseStore(db, store, uid),
        remains: async () => {
          const held = await holdsUser(db, store, uid).catch(() => true);
          if (held) return true;
          if (storeLabel(store) === `${USER_RECORDS_COLLECTION}/{uid}`) {
            return hasVerifiedSubcollectionRemnant(db, uid).catch(() => true);
          }
          return false;
        },
      })),
  ];
  const keyedJobs = (tier: number): Job[] =>
    keys
      ? keyed
          .filter((k) => (k.keyTier ?? 0) === tier)
          .map((k) => ({
            label: k.label,
            erase: async () => k.erase(db, keys),
            remains: async () => k.remains(db, keys).catch(() => true),
          }))
      : [];
  await runPhase(
    [...keyedJobs(0), ...[userId, ...linked].flatMap((uid) => uidJobs(uid, 0))],
    userId
  );
  for (const tier of [1, 2]) {
    if (linked.length > 0)
      await runPhase(
        linked.flatMap((uid) => uidJobs(uid, tier)),
        userId
      );
  }
  for (const tier of [1, 2]) {
    await runPhase([...keyedJobs(tier), ...uidJobs(userId, tier)], userId);
  }
  await Promise.all([userId, ...linked].map(async (uid) => eraseVocalBaselineForUser(uid, null)));
  await eraseUserOutreachData(userId);
}

export interface EraseOptions {
  /**
   * The data only, the account kept (DELETE /api/export/all): the sign-ins are held while
   * the erasure runs, not refused for good; the caller releases them when it ends (#3292)
   */
  signIns?: SignInHold;
}

/**
 * Marks each record `erasing` (utils/erasing-mark.ts) before anything is deleted. A write still running for the
 * person (a live call's team insight, insight-store.ts) reads the record in its own
 * transaction and stops on the mark, so it can't recreate a document under a record that
 * is about to go: the record itself is deleted last, since a retry reads the keys from it
 * (erasure-keys.ts). One update, which needs the record to exist: a write that read the
 * record before the mark either lands first (and is erased with the rest) or is retried
 * and finds the mark. A record that doesn't exist isn't created. Any other failure fails
 * the erasure before anything is deleted. Their tokens stop working here now: held while
 * the account is kept (signIns), else for good.
 */
async function markErasing(
  db: Db,
  userIds: readonly string[],
  signIns?: SignInHold
): Promise<void> {
  if (!signIns?.hold(userIds)) for (const uid of userIds) invalidateAccount(uid, 'gone');
  const mark = erasingMark();
  await Promise.all(
    userIds.map(async (uid) =>
      db
        .collection(USER_RECORDS_COLLECTION)
        .doc(uid)
        .update(mark)
        .catch((error: unknown) => {
          if ((error as { code?: unknown } | null)?.code !== NOT_FOUND) throw error;
        })
    )
  );
}

/**
 * Without the keys the stores they name can't be erased or shown empty, so nothing is
 * erased and the erasure fails, to be retried; the Stripe ids are kept before any
 * profile holding them goes.
 */
async function gatherKeys(
  db: Db,
  userId: string,
  keyed: readonly KeyedStore[]
): Promise<ErasureKeys> {
  try {
    const keys = await gatherErasureKeys(db, userId);
    await keepStripeCustomersForCleanup(db, keys.stripeCustomerIds);
    return keys;
  } catch (error) {
    log.error(
      { error: erasureErrorCode(error), userId },
      "Couldn't read the keys to erase by; nothing erased"
    );
    const labels = keyed.map((k) => k.label).join(',');
    throw new Error(`User record not fully erased: keys unreadable, so not erased: ${labels}`);
  }
}

function defaultDb(): Db {
  if (!ensureFirebaseAdmin()) throw new Error('Firebase Admin is not initialized');
  return getAdminFirestore();
}
