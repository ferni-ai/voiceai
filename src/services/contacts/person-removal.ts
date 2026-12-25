/**
 * Removing someone from "People You've Told Me About", from every store that holds them.
 *
 * The panel's Remove button sent DELETE /api/contacts/:id, a route that didn't exist, so
 * nobody could ever be removed. A person can live in two stores: `contact_relationships`
 * (added in the panel, or synced there by data capture) and `user_contacts` (saved by the
 * voice agent), linked by the relationship's `contactId`. Removing them deletes both, and
 * the interactions logged with them, so the agent's next read no longer has them.
 *
 * @module services/contacts/person-removal
 */

import type {
  CollectionReference,
  Firestore,
  QueryDocumentSnapshot,
  WriteBatch,
} from '@google-cloud/firestore';
import type { FactCopies } from '../../memory/index.js';
import { createLogger } from '../../utils/safe-logger.js';
import {
  deleteContact,
  getUserContacts,
  loadUserContacts,
} from '../identity/contacts/contacts-management.js';
import {
  clearCache,
  forgetContact,
  getContact,
  loadContacts,
  type ContactRelationship,
} from './contact-relationship-service.js';
import { fromSavedContact, mentionedPersonId, samePerson } from './people-list.js';
import { getFirestoreDatabase } from '../../config/environment.js';

const log = createLogger({ module: 'person-removal' });
const CANONICAL_FACT_V2 = 2;
/** Docs a removal reads per memory collection before it stops and reports itself incomplete */
const PERSON_SCAN_CAP = 20_000;
const SCAN_PAGE = 500;

let db: Promise<Firestore> | null = null;

/** The same database the two contact services use */
function contactsDb(): Promise<Firestore> {
  db ??= import('@google-cloud/firestore').then(
    ({ Firestore }) =>
      new Firestore({
        projectId: process.env.GOOGLE_CLOUD_PROJECT || process.env.GCLOUD_PROJECT,
        databaseId: getFirestoreDatabase(),
      })
  );
  return db;
}

export interface Removal {
  /** contact_relationships docs deleted */
  relationships: number;
  /** user_contacts docs deleted */
  saved: number;
  /** contact_interactions docs deleted */
  interactions: number;
  /** dynamic_facts docs soft-forgotten */
  dynamicFacts?: number;
  /** canonical facts docs soft-forgotten */
  canonicalFacts?: number;
  /** users/{uid}/relationships docs deleted */
  userRelationships?: number;
  /**
   * Canonical facts kept that may still be about them: made from their dynamic facts and
   * someone else's (one fact both said), or from none this removal read, under the key a
   * cut-down form of their name shares ("smith" for "Ольга Smith"). Nothing ties these to
   * them alone, and asking again would find the same, so `complete` doesn't wait on them.
   */
  unconfirmedFacts?: number;
  /**
   * Every memory store was read to the end and written. False when a scan stopped at
   * PERSON_SCAN_CAP or a store failed: some of what Ferni knows about them may remain.
   */
  complete: boolean;
}

interface Cascade {
  dynamicFacts: number;
  canonicalFacts: number;
  userRelationships: number;
  unconfirmedFacts: number;
  complete: boolean;
}

const NOTHING: Cascade = {
  dynamicFacts: 0,
  canonicalFacts: 0,
  userRelationships: 0,
  unconfirmedFacts: 0,
  complete: true,
};

type Data = Record<string, unknown>;
type Memory = typeof import('../../memory/index.js');
type IsSubjectNamed = Memory['isSubjectNamed'];
type SavedContact = Awaited<ReturnType<typeof getUserContacts>>[number];

const normName = (s: unknown): string =>
  String(s ?? '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');

const isLive = (d: Data): boolean => typeof d.forgottenAt !== 'string';

function subjectMatchesName(
  subjectId: unknown,
  names: ReadonlySet<string>,
  isSubjectNamed: IsSubjectNamed,
  mentionedId?: string
): boolean {
  const raw = String(subjectId ?? '').trim();
  if (!raw) return false;
  const cleaned = raw
    .replace(/^\w+:/, '')
    .replace(/[-_]+/g, ' ')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
  if (names.has(cleaned) || [...names].some((n) => isSubjectNamed(raw, n))) return true;
  return Boolean(mentionedId && cleaned && mentionedPersonId(cleaned) === mentionedId);
}

function docMatchesPerson(
  data: Data,
  names: ReadonlySet<string>,
  isSubjectNamed: IsSubjectNamed,
  mentionedId?: string
): boolean {
  const entity = normName(data.entityName);
  const value = normName(data.value);
  if (entity && names.has(entity)) return true;
  if (value && names.has(value)) return true;
  if (subjectMatchesName(data.subjectId, names, isSubjectNamed, mentionedId)) return true;
  if (mentionedId) {
    if (entity && mentionedPersonId(entity) === mentionedId) return true;
    if (value && mentionedPersonId(value) === mentionedId) return true;
  }
  return false;
}

function relationshipMatchesPerson(
  data: Data,
  names: ReadonlySet<string>,
  mentionedId?: string
): boolean {
  const candidateName = normName(data.name ?? data.personName ?? data.displayName);
  if (!candidateName) return false;
  if (names.has(candidateName)) return true;
  return Boolean(mentionedId && mentionedPersonId(candidateName) === mentionedId);
}

/**
 * Which canonical facts to forget, read after dynamic_facts so `copies` knows whose dynamic
 * facts each was made from, plus a count of the kept ones that may still be theirs. `others`
 * is everyone else's names (saved, or on a live dynamic fact), null when not all were read.
 */
function canonicalMatcher(
  memory: Memory,
  copies: FactCopies,
  seen: {
    known: ReadonlySet<string>;
    aboutThem: (d: Data) => boolean;
    others: ReadonlySet<string> | null;
  },
  dynamic: { complete: boolean }
): { matches: (d: Data) => boolean; unconfirmed: () => number } {
  const { known, aboutThem, others } = seen;
  // The keys their names had with the flag off where those lost letters ("Łukasz" -> "ukasz")
  const cut = [...known].map((n) => memory.cutDownSlug(n)).filter((c) => c !== null);
  const cutKeys = new Set(cut.map((c) => c.slug));
  const wholeKeys = new Set(cut.filter((c) => c.whole).map((c) => c.slug));
  // A key another name has, with the flag on or off ("Ukasz", a second "Łukasz"), isn't theirs
  const othersKeys = others === null ? null : new Set([...others].flatMap(memory.nameKeys));
  const noOneElses = (key: string): boolean => othersKeys !== null && !othersKeys.has(key);
  let unconfirmedFacts = 0;
  const matches = (d: Data): boolean => {
    if (!isLive(d)) return false;
    if (aboutThem(d)) return true;
    const from = copies.madeFrom(d);
    const key = String(d.subjectId ?? '').replace(/^\w+:/, '');
    if (from.theirs && !from.others) return true;
    // No dynamic fact left owns it: theirs when filed under the key their whole name had, no
    // other name has that key, and the dynamic facts were all read, so no source was another's
    if (from.orphaned && dynamic.complete && wholeKeys.has(key) && noOneElses(key)) return true;
    // Kept, but maybe theirs: one fact both said, or one under a cut-down key of their name
    // with a source no one's
    if (from.theirs || (from.unclaimed && cutKeys.has(key))) unconfirmedFacts += 1;
    return false;
  };
  return { matches, unconfirmed: () => unconfirmedFacts };
}

/**
 * Reads each dynamic fact: whether it is theirs and live. On the way it learns, for the
 * canonical facts read after, the name of someone known only by a hash, the names of everyone
 * else on a live fact, and which facts were made from whose.
 */
function dynamicReader(
  copies: FactCopies,
  { known, others }: { known: Set<string>; others: Set<string> },
  aboutThem: (d: Data) => boolean,
  mentionedId: string | undefined
): (d: Data, id: string) => boolean {
  return (d, id) => {
    const entity = normName(d.entityName);
    if (mentionedId && entity && mentionedPersonId(entity) === mentionedId) known.add(entity);
    const about = aboutThem(d);
    if (!about && isLive(d) && entity) others.add(entity);
    // Theirs count once forgotten too, so asking again can finish; someone else's only while live
    if (about || isLive(d)) copies.add(id, d, about);
    return about && isLive(d);
  };
}

async function bumpForgottenGenerationBestEffort(
  firestore: Firestore,
  userId: string
): Promise<void> {
  try {
    const ref = firestore
      .collection('bogle_users')
      .doc(userId)
      .collection('memory_state')
      .doc('forgotten');
    await firestore.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      const prev = snap.exists ? snap.data()?.generation : 0;
      const next = typeof prev === 'number' ? prev + 1 : 1;
      tx.set(ref, { generation: next }, { merge: true });
    });
  } catch (err) {
    log.warn({ error: String(err), userId }, 'Best-effort forget generation bump failed');
  }
}

/**
 * Every doc in the collection, a page at a time in document-id order, up to `cap` docs.
 * One unordered read of the first N docs missed whatever sat past them.
 */
async function readAll(
  col: CollectionReference,
  cap: number
): Promise<{ docs: QueryDocumentSnapshot[]; complete: boolean }> {
  const size = Math.min(SCAN_PAGE, cap);
  const docs: QueryDocumentSnapshot[] = [];
  let last: QueryDocumentSnapshot | undefined;
  for (;;) {
    const page = last ? col.startAfter(last) : col;
    // eslint-disable-next-line no-await-in-loop -- each page starts after the one before
    const snap = await page.limit(size).get();
    docs.push(...snap.docs);
    if (snap.docs.length < size) return { docs, complete: true };
    if (docs.length >= cap) return { docs, complete: false };
    last = snap.docs[snap.docs.length - 1];
  }
}

/**
 * Read one memory store to the end (up to the cap) and write each doc that matches, in
 * batches. Never throws: a failed store counts as not complete.
 */
async function sweepStore(
  firestore: Firestore,
  col: CollectionReference,
  sweep: {
    store: string;
    userId: string;
    scanCap: number;
    matches: (data: Data, id: string) => boolean;
    write: (batch: WriteBatch, doc: QueryDocumentSnapshot) => void;
  }
): Promise<{ count: number; complete: boolean }> {
  try {
    const snap = await readAll(col, sweep.scanCap);
    const matched = snap.docs.filter((d) => sweep.matches(d.data(), d.id));
    for (let i = 0; i < matched.length; i += 400) {
      const batch = firestore.batch();
      for (const d of matched.slice(i, i + 400)) sweep.write(batch, d);
      // eslint-disable-next-line no-await-in-loop -- batches commit sequentially
      await batch.commit();
    }
    return { count: matched.length, complete: snap.complete };
  } catch (err) {
    log.warn(
      { error: String(err), userId: sweep.userId, store: sweep.store },
      'Best-effort person memory cleanup failed'
    );
    return { count: 0, complete: false };
  }
}

async function cascadeForgetPersonMemories(
  userId: string,
  names: ReadonlySet<string>,
  mentionedId: string | undefined,
  scanCap: number,
  savedOthers: ReadonlySet<string> | null
): Promise<Cascade> {
  let firestore: Firestore;
  let memory: Memory;
  let copies: FactCopies;
  try {
    firestore = await contactsDb();
    // Loaded here, not at the top: the routes that import this file don't need the memory stores
    memory = await import('../../memory/index.js');
    copies = memory.createFactCopies();
  } catch (err) {
    log.warn({ error: String(err), userId }, 'Person memory cleanup could not start');
    return { ...NOTHING, complete: false };
  }
  const { isSubjectNamed } = memory;

  const at = new Date().toISOString();
  const userDoc = firestore.collection('bogle_users').doc(userId);
  // A canonical key is made from the name ("O'Brien" -> "entity:o-brien"), so the names of
  // someone known only by a hash are learned while dynamic_facts is read
  const known = new Set(names);
  const others = new Set(savedOthers);
  const aboutThem = (d: Data): boolean => docMatchesPerson(d, known, isSubjectNamed, mentionedId);

  // 1. Soft-forget matching docs in bogle_users/{uid}/dynamic_facts
  const dynamic = await sweepStore(firestore, userDoc.collection('dynamic_facts'), {
    store: 'dynamic_facts',
    userId,
    scanCap,
    matches: dynamicReader(copies, { known, others }, aboutThem, mentionedId),
    write: (batch, d) => batch.update(d.ref, { forgottenAt: at, syncedToSpanner: false }),
  });

  const seen = { known, aboutThem, others: savedOthers === null ? null : others };
  const theirCanonical = canonicalMatcher(memory, copies, seen, dynamic);

  // 2. Soft-forget matching docs in bogle_users/{uid}/facts (Wave-2 canonical)
  const canonical = await sweepStore(firestore, userDoc.collection('facts'), {
    store: 'facts',
    userId,
    scanCap,
    matches: theirCanonical.matches,
    write: (batch, d) =>
      batch.update(
        d.ref,
        d.data().v === CANONICAL_FACT_V2
          ? { forgottenAt: at, retractedByUser: true, epistemicState: 'retracted' }
          : { forgottenAt: at }
      ),
  });

  if (dynamic.count > 0 || canonical.count > 0) {
    await bumpForgottenGenerationBestEffort(firestore, userId);
  }

  // 3. Delete matching docs in users/{uid}/relationships
  const relationships = await sweepStore(
    firestore,
    firestore.collection('users').doc(userId).collection('relationships'),
    {
      store: 'relationships',
      userId,
      scanCap,
      matches: (d) => relationshipMatchesPerson(d, names, mentionedId),
      write: (batch, d) => batch.delete(d.ref),
    }
  );

  const cascade: Cascade = {
    dynamicFacts: dynamic.count,
    canonicalFacts: canonical.count,
    userRelationships: relationships.count,
    unconfirmedFacts: theirCanonical.unconfirmed(),
    complete: dynamic.complete && canonical.complete && relationships.complete,
  };
  if (!cascade.complete) {
    log.warn(
      { userId, ...cascade },
      'Person removal did not finish: a memory scan hit its cap or a store failed'
    );
  }
  return cascade;
}

/**
 * The names of everyone else saved in either contact store, or null when a store couldn't be
 * read: a key one of them has isn't the removed person's alone.
 */
async function savedOtherNames(
  userId: string,
  kept: ContactRelationship | null,
  saved: readonly SavedContact[]
): Promise<Set<string> | null> {
  const [panel, voice] = await Promise.all([loadContacts(userId), loadUserContacts(userId)]);
  if (!panel.ok || !voice.ok) return null;
  const removed = new Set(saved.map((c) => c.id));
  const names = [
    ...panel.contacts.filter((c) => c.id !== kept?.id).map((c) => c.name),
    ...voice.contacts.filter((c) => !removed.has(c.id)).map((c) => c.displayName),
  ];
  return new Set(names.map(normName).filter(Boolean));
}

/** Someone known only from what they said on calls (`mentioned_<hash>`): only memories to forget. */
async function removeMentioned(
  userId: string,
  identifier: string,
  scanCap: number
): Promise<Removal | null> {
  const others = await savedOtherNames(userId, null, []);
  const cascade = await cascadeForgetPersonMemories(userId, new Set(), identifier, scanCap, others);
  const found = cascade.dynamicFacts + cascade.canonicalFacts + cascade.userRelationships;
  if (found === 0 && cascade.complete) return null;
  const removal: Removal = { relationships: 0, saved: 0, interactions: 0, ...cascade };
  log.info({ userId, ...removal }, 'Mentioned person removed');
  return removal;
}

/** Their contact records and logged interactions, and this process's caches of them. */
async function deleteContactRecords(
  userId: string,
  identifier: string,
  kept: ContactRelationship | null,
  saved: readonly SavedContact[]
): Promise<number> {
  const firestore = await contactsDb();
  const contactIds = [...new Set([identifier, kept?.contactId, ...saved.map((c) => c.id)])].filter(
    (id): id is string => !!id
  );
  const interactions = contactIds.length
    ? await firestore
        .collection('contact_interactions')
        .where('userId', '==', userId)
        .where('contactId', 'in', contactIds.slice(0, 30))
        .get()
    : null;

  const refs = [
    ...(kept ? [firestore.collection('contact_relationships').doc(kept.id)] : []),
    ...saved.map((c) => firestore.collection('user_contacts').doc(c.id)),
    ...(interactions?.docs.map((d) => d.ref) ?? []),
  ];
  for (let i = 0; i < refs.length; i += 400) {
    const batch = firestore.batch();
    for (const ref of refs.slice(i, i + 400)) batch.delete(ref);
    // eslint-disable-next-line no-await-in-loop -- batches commit one after another
    await batch.commit();
  }

  // This process's caches and the semantic index forget them too
  if (kept) forgetContact(userId, kept);
  else clearCache(userId);
  for (const contact of saved) deleteContact(contact.id);
  return interactions?.size ?? 0;
}

/**
 * Remove this user's person by id, contact id or email. Null when they have nobody by
 * that identifier, so another user's contact is never touched.
 *
 * What Ferni remembers about them goes first; their contact records are deleted only when
 * that finished. A removal that stopped part way (`complete: false`) keeps the records, so
 * asking again finds the person and carries on, instead of answering "not found" while
 * facts about them remain.
 */
export async function removePerson(
  userId: string,
  identifier: string,
  scanCap: number = PERSON_SCAN_CAP
): Promise<Removal | null> {
  const kept = await getContact(userId, identifier);
  const saved = (await getUserContacts(userId)).filter(
    (c) => c.id === identifier || (kept !== null && samePerson(kept, fromSavedContact(c)))
  );
  if (!kept && saved.length === 0) {
    return identifier.startsWith('mentioned_')
      ? removeMentioned(userId, identifier, scanCap)
      : null;
  }

  // Ferni's memory of them first, so a partial removal leaves them findable to retry
  const names = new Set<string>(
    [kept?.name, ...saved.map((c) => c.displayName)].map(normName).filter(Boolean)
  );
  const cascade: Cascade =
    names.size > 0
      ? await cascadeForgetPersonMemories(
          userId,
          names,
          undefined,
          scanCap,
          await savedOtherNames(userId, kept, saved)
        )
      : NOTHING;
  if (!cascade.complete) {
    const removal: Removal = { relationships: 0, saved: 0, interactions: 0, ...cascade };
    log.warn({ userId, ...removal }, 'Person not removed: their memories did not all clear');
    return removal;
  }

  const interactions = await deleteContactRecords(userId, identifier, kept, saved);
  const removal: Removal = {
    relationships: kept ? 1 : 0,
    saved: saved.length,
    interactions,
    ...cascade,
  };
  log.info({ userId, ...removal }, 'Person removed');
  return removal;
}
