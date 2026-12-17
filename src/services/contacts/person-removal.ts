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

import type { Firestore } from '@google-cloud/firestore';
import { createLogger } from '../../utils/safe-logger.js';
import { deleteContact, getUserContacts } from '../identity/contacts/contacts-management.js';
import { clearCache, forgetContact, getContact } from './contact-relationship-service.js';
import { fromSavedContact, mentionedPersonId, samePerson } from './people-list.js';
import { getFirestoreDatabase } from '../../config/environment.js';

const log = createLogger({ module: 'person-removal' });
const CANONICAL_FACT_V2 = 2;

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
}

const normName = (s: unknown): string =>
  String(s ?? '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');

function subjectMatchesName(
  subjectId: unknown,
  names: ReadonlySet<string>,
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
  if (names.has(cleaned)) return true;
  return Boolean(mentionedId && cleaned && mentionedPersonId(cleaned) === mentionedId);
}

function docMatchesPerson(
  data: Record<string, unknown>,
  names: ReadonlySet<string>,
  mentionedId?: string
): boolean {
  const entity = normName(data.entityName);
  const value = normName(data.value);
  if (entity && names.has(entity)) return true;
  if (value && names.has(value)) return true;
  if (subjectMatchesName(data.subjectId, names, mentionedId)) return true;
  if (mentionedId) {
    if (entity && mentionedPersonId(entity) === mentionedId) return true;
    if (value && mentionedPersonId(value) === mentionedId) return true;
  }
  return false;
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

async function cascadeForgetPersonMemories(
  userId: string,
  names: ReadonlySet<string>,
  mentionedId?: string
): Promise<{ dynamicFacts: number; canonicalFacts: number; userRelationships: number }> {
  let firestore: Firestore;
  try {
    firestore = await contactsDb();
  } catch {
    return { dynamicFacts: 0, canonicalFacts: 0, userRelationships: 0 };
  }

  const at = new Date().toISOString();
  let dynamicFacts = 0;
  let canonicalFacts = 0;
  let userRelationships = 0;

  // 1. Soft-forget matching docs in bogle_users/{uid}/dynamic_facts
  try {
    const col = firestore.collection('bogle_users').doc(userId).collection('dynamic_facts');
    const snap = await col.limit(500).get();
    const matched = snap.docs.filter(
      (d) =>
        typeof d.data().forgottenAt !== 'string' && docMatchesPerson(d.data(), names, mentionedId)
    );
    for (let i = 0; i < matched.length; i += 400) {
      const batch = firestore.batch();
      for (const d of matched.slice(i, i + 400)) {
        batch.update(d.ref, { forgottenAt: at, syncedToSpanner: false });
      }
      // eslint-disable-next-line no-await-in-loop -- batches commit sequentially
      await batch.commit();
    }
    dynamicFacts = matched.length;
  } catch (err) {
    log.warn({ error: String(err), userId }, 'Best-effort dynamic_facts person forget failed');
  }

  // 2. Soft-forget matching docs in bogle_users/{uid}/facts (Wave-2 canonical)
  try {
    const col = firestore.collection('bogle_users').doc(userId).collection('facts');
    const snap = await col.limit(500).get();
    const matched = snap.docs.filter(
      (d) =>
        typeof d.data().forgottenAt !== 'string' && docMatchesPerson(d.data(), names, mentionedId)
    );
    for (let i = 0; i < matched.length; i += 400) {
      const batch = firestore.batch();
      for (const d of matched.slice(i, i + 400)) {
        const patch =
          d.data().v === CANONICAL_FACT_V2
            ? { forgottenAt: at, retractedByUser: true, epistemicState: 'retracted' }
            : { forgottenAt: at };
        batch.update(d.ref, patch);
      }
      // eslint-disable-next-line no-await-in-loop -- batches commit sequentially
      await batch.commit();
    }
    canonicalFacts = matched.length;
  } catch (err) {
    log.warn({ error: String(err), userId }, 'Best-effort canonical facts person forget failed');
  }

  if (dynamicFacts > 0 || canonicalFacts > 0) {
    await bumpForgottenGenerationBestEffort(firestore, userId);
  }

  // 3. Delete matching docs in users/{uid}/relationships
  try {
    const col = firestore.collection('users').doc(userId).collection('relationships');
    const snap = await col.limit(200).get();
    const matched = snap.docs.filter((d) => {
      const data = d.data();
      const candidateName = normName(data.name ?? data.personName ?? data.displayName);
      if (candidateName && names.has(candidateName)) return true;
      if (mentionedId && candidateName && mentionedPersonId(candidateName) === mentionedId) {
        return true;
      }
      return false;
    });
    for (let i = 0; i < matched.length; i += 400) {
      const batch = firestore.batch();
      for (const d of matched.slice(i, i + 400)) batch.delete(d.ref);
      // eslint-disable-next-line no-await-in-loop -- batches commit sequentially
      await batch.commit();
    }
    userRelationships = matched.length;
  } catch (err) {
    log.warn({ error: String(err), userId }, 'Best-effort users/relationships cleanup failed');
  }

  return { dynamicFacts, canonicalFacts, userRelationships };
}

/**
 * Remove this user's person by id, contact id or email. Null when they have nobody by
 * that identifier, so another user's contact is never touched.
 */
export async function removePerson(userId: string, identifier: string): Promise<Removal | null> {
  const kept = await getContact(userId, identifier);
  const saved = (await getUserContacts(userId)).filter(
    (c) => c.id === identifier || (kept !== null && samePerson(kept, fromSavedContact(c)))
  );
  const isMentioned = identifier.startsWith('mentioned_');

  if (!kept && saved.length === 0) {
    if (!isMentioned) return null;
    const cascade = await cascadeForgetPersonMemories(userId, new Set(), identifier);
    if (
      cascade.dynamicFacts === 0 &&
      cascade.canonicalFacts === 0 &&
      cascade.userRelationships === 0
    ) {
      return null;
    }
    const removal: Removal = {
      relationships: 0,
      saved: 0,
      interactions: 0,
      ...cascade,
    };
    log.info({ userId, ...removal }, 'Mentioned person removed');
    return removal;
  }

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

  // Best-effort cascade to memory stores so Ferni stops mentioning the removed person
  const names = new Set<string>(
    [kept?.name, ...saved.map((c) => c.displayName)].map(normName).filter(Boolean)
  );
  const cascade =
    names.size > 0
      ? await cascadeForgetPersonMemories(userId, names)
      : { dynamicFacts: 0, canonicalFacts: 0, userRelationships: 0 };

  const removal: Removal = {
    relationships: kept ? 1 : 0,
    saved: saved.length,
    interactions: interactions?.size ?? 0,
    ...cascade,
  };
  log.info({ userId, ...removal }, 'Person removed');
  return removal;
}
