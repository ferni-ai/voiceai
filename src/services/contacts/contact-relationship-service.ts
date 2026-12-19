/**
 * Contact Relationship Service
 *
 * Tracks relationship context, interactions, follow-ups, insights, and history
 * for contacts. Pure scoring, search, insight, and analytics logic lives under
 * `./contact-relationship/`.
 *
 * @module services/contacts
 */

import type { DocumentData, Firestore as FirestoreType } from '@google-cloud/firestore';
import { createExpiringMarks } from '../../utils/expiring-marks.js';
import { cleanForFirestore, toSafeDate } from '../../utils/firestore-utils.js';
import { getLogger } from '../../utils/safe-logger.js';
import { onContactChange, onContactInteractionChange } from '../data-layer/hooks/contacts-hooks.js';
import { contactIdForLog } from './contact-log-id.js';
import {
  computeInteractionStats,
  computeTopicsToDiscuss,
} from './contact-relationship/history-analytics.js';
import {
  buildRelationshipInsights,
  filterContactsByQuery,
  formatContactContext,
  NEEDS_ATTENTION_AFTER_DAYS,
  selectContactsNeedingAttention,
} from './contact-relationship/insights-and-search.js';
import {
  applyInteractionToContact,
  buildNewContactRecord,
  computeWeeklyStreak,
} from './contact-relationship/interaction-scoring.js';
import type {
  ContactInsight,
  ContactRelationship,
  ContactsLoad,
  ContactTopic,
  FollowUpReminder,
  InteractionRecord,
  InteractionStats,
  InteractionType,
  TopicDiscussionSuggestion,
} from './contact-relationship/types.js';
import { interactionFields } from './last-interaction.js';

export { daysSinceLastInteraction, formatDaysAgo } from './last-interaction.js';
export { NEEDS_ATTENTION_AFTER_DAYS };
export type {
  ContactInsight,
  ContactRelationship,
  ContactsLoad,
  ContactTopic,
  FollowUpReminder,
  InteractionRecord,
  InteractionType,
};

const log = getLogger();
const CONTACTS_COLLECTION = 'contact_relationships';
const INTERACTIONS_COLLECTION = 'contact_interactions';

let db: FirestoreType | null = null;
let dbInitPromise: Promise<FirestoreType | null> | null = null;

async function initializeFirestore(): Promise<FirestoreType | null> {
  try {
    const { sharedFirestore } = await import('../../utils/shared-firestore.js');
    db = sharedFirestore({
      projectId: process.env.GOOGLE_CLOUD_PROJECT ?? process.env.GCLOUD_PROJECT,
      databaseId: process.env.FIRESTORE_DATABASE ?? '(default)',
    });
    log.info('Contact relationship Firestore initialized');
    return db;
  } catch (error) {
    log.warn({ error }, 'Firestore not available for contact relationships');
    dbInitPromise = null;
    return null;
  }
}

async function getFirestore(): Promise<FirestoreType | null> {
  if (db !== null) return db;
  if (dbInitPromise !== null) return dbInitPromise;
  dbInitPromise = initializeFirestore();
  return dbInitPromise;
}

const contactCache = new Map<string, ContactRelationship[]>();
const loadedUsers = createExpiringMarks();
const loadFailures = new Map<string, string>();

/** This user's contacts, or why they couldn't be read. */
export async function loadContacts(userId: string): Promise<ContactsLoad<ContactRelationship>> {
  await ensureUserLoaded(userId);
  const error = loadFailures.get(userId);
  return error !== undefined
    ? { ok: false, error }
    : { ok: true, contacts: contactCache.get(userId) ?? [] };
}

/** Get all contacts for a user. */
export async function getContacts(userId: string): Promise<ContactRelationship[]> {
  await ensureUserLoaded(userId);
  return contactCache.get(userId) ?? [];
}

/** Get a specific contact by ID or email. */
export async function getContact(
  userId: string,
  identifier: string
): Promise<ContactRelationship | null> {
  const contacts = await getContacts(userId);
  const lower = identifier.toLowerCase();
  return (
    contacts.find(
      (c) => c.id === identifier || c.email?.toLowerCase() === lower || c.contactId === identifier
    ) ?? null
  );
}

/** Create or update a contact. */
export async function upsertContact(
  userId: string,
  contact: Partial<ContactRelationship> & { name: string; contactId: string }
): Promise<ContactRelationship> {
  await ensureUserLoaded(userId);

  const contacts = contactCache.get(userId) ?? [];
  const existingIndex = contacts.findIndex(
    (c) => c.contactId === contact.contactId || c.id === contact.id
  );
  const now = new Date();
  let saved: ContactRelationship;

  const existing = existingIndex >= 0 ? contacts[existingIndex] : undefined;
  if (existing !== undefined) {
    saved = { ...existing, ...contact, updatedAt: now };
    contacts[existingIndex] = saved;
  } else {
    saved = buildNewContactRecord(userId, contact, now);
    contacts.push(saved);
  }

  contactCache.set(userId, contacts);
  await persistContact(saved);
  log.info({ userId, id: contactIdForLog(saved.id), hasName: saved.name !== '' }, 'Contact saved');
  return saved;
}

async function detectStreak(
  userId: string,
  contactId: string,
  interactionType: InteractionType
): Promise<{ isStreak: boolean; streakCount: number }> {
  const firestore = await getFirestore();
  if (firestore === null) return { isStreak: false, streakCount: 0 };

  try {
    const snapshot = await firestore
      .collection(INTERACTIONS_COLLECTION)
      .where('userId', '==', userId)
      .where('contactId', '==', contactId)
      .where('type', '==', interactionType)
      .orderBy('date', 'desc')
      .limit(20)
      .get();

    if (snapshot.empty) return { isStreak: false, streakCount: 1 };

    const dates = snapshot.docs.map((doc) => {
      const data = doc.data();
      return toSafeDate(data.date);
    });
    return computeWeeklyStreak(dates);
  } catch (error) {
    log.warn({ error: String(error) }, 'Failed to detect streak');
    return { isStreak: false, streakCount: 0 };
  }
}

/** Record an interaction with a contact and update relationship metrics. */
export async function recordInteraction(
  userId: string,
  interaction: Omit<InteractionRecord, 'id'>
): Promise<InteractionRecord> {
  const contact = await getContact(userId, interaction.contactId);
  const now = new Date();
  const streakInfo = await detectStreak(userId, interaction.contactId, interaction.type);

  if (contact !== null) {
    applyInteractionToContact(contact, interaction, now);
    await persistContact(contact);
  }

  const fullInteraction: InteractionRecord = {
    ...interaction,
    id: `int_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`,
    isStreak: streakInfo.isStreak,
    streakCount: streakInfo.streakCount,
  };

  await persistInteraction(fullInteraction);
  log.info(
    {
      userId,
      contactId: contactIdForLog(interaction.contactId),
      type: interaction.type,
      isStreak: streakInfo.isStreak,
      streakCount: streakInfo.streakCount,
    },
    'Interaction recorded'
  );
  return fullInteraction;
}

/** Set a follow-up reminder for a contact. */
export async function setFollowUp(
  userId: string,
  contactId: string,
  followUp: Omit<FollowUpReminder, 'completed'>
): Promise<void> {
  const contact = await getContact(userId, contactId);
  if (contact === null) {
    log.warn({ userId, contactId: contactIdForLog(contactId) }, 'Contact not found for follow-up');
    return;
  }

  contact.pendingFollowUp = { ...followUp, completed: false };
  contact.updatedAt = new Date();
  await persistContact(contact);
  log.info({ userId, dueDate: followUp.dueDate }, 'Follow-up reminder set');
}

/** Complete a follow-up reminder. */
export async function completeFollowUp(userId: string, contactId: string): Promise<void> {
  const contact = await getContact(userId, contactId);
  if (contact?.pendingFollowUp === undefined) return;

  contact.pendingFollowUp.completed = true;
  contact.lastFollowUpDate = new Date();
  contact.updatedAt = new Date();
  await persistContact(contact);
}

/** Relationship insights for a user. Nobody they have lost is "weakening" or "overdue". */
export async function getRelationshipInsights(userId: string): Promise<ContactInsight[]> {
  const contacts = await getContacts(userId);
  return buildRelationshipInsights(contacts);
}

/** Contacts ranked by attention urgency. */
export async function getContactsNeedingAttention(
  userId: string,
  limit = 5
): Promise<ContactRelationship[]> {
  const contacts = await getContacts(userId);
  return selectContactsNeedingAttention(contacts, limit);
}

/** Search contacts by name, topic, or relationship alias with fallback to saved contacts. */
export async function searchContacts(
  userId: string,
  query: string
): Promise<ContactRelationship[]> {
  const contacts = await getContacts(userId);
  const queryLower = query.toLowerCase().trim();
  const results = filterContactsByQuery(contacts, queryLower);

  if (results.length === 0) {
    try {
      const { searchContacts: searchMainContacts } = await import('../contacts.js');
      const { fromSavedContact } = await import('./people-list.js');
      const mainResults = await searchMainContacts(userId, queryLower);
      for (const { contact: mainContact } of mainResults) {
        if (
          mainContact.phones?.[0]?.number !== undefined ||
          mainContact.emails?.[0]?.address !== undefined
        ) {
          results.push(fromSavedContact(mainContact));
          log.info({ userId }, 'Found contact in main contacts service (fallback)');
        }
      }
    } catch (fallbackErr) {
      log.debug({ error: String(fallbackErr) }, 'Fallback contact search failed (non-fatal)');
    }
  }

  return results;
}

/** Get formatted context for a contact (for LLM). */
export async function getContactContext(userId: string, contactId: string): Promise<string | null> {
  const contact = await getContact(userId, contactId);
  return contact !== null ? formatContactContext(contact) : null;
}

/** Get full interaction history for a contact. */
export async function getInteractionHistory(
  userId: string,
  contactId: string,
  options: { limit?: number; type?: InteractionType; since?: Date } = {}
): Promise<InteractionRecord[]> {
  const firestore = await getFirestore();
  if (firestore === null) return [];

  try {
    let query = firestore
      .collection(INTERACTIONS_COLLECTION)
      .where('userId', '==', userId)
      .where('contactId', '==', contactId);

    if (options.type !== undefined) query = query.where('type', '==', options.type);
    if (options.since !== undefined) query = query.where('date', '>=', options.since);
    query = query.orderBy('date', 'desc');
    if (options.limit !== undefined) query = query.limit(options.limit);

    const snapshot = await query.get();
    return snapshot.docs.map((doc): InteractionRecord => {
      const data = doc.data() as InteractionRecord;
      return { ...data, id: doc.id, date: toSafeDate(data.date) };
    });
  } catch (error) {
    log.warn(
      { error: String(error), userId, contactId: contactIdForLog(contactId) },
      'Failed to get interaction history'
    );
    return [];
  }
}

/** Get interaction statistics for a contact. */
export async function getInteractionStats(
  userId: string,
  contactId: string
): Promise<InteractionStats> {
  const history = await getInteractionHistory(userId, contactId, { limit: 100 });
  return computeInteractionStats(history);
}

/** Get conversation topics to bring up with a contact. */
export async function getTopicsToDiscuss(
  userId: string,
  contactId: string
): Promise<TopicDiscussionSuggestion[]> {
  const contact = await getContact(userId, contactId);
  return contact !== null ? computeTopicsToDiscuss(contact) : [];
}

function hydrateContactDoc(data: DocumentData): ContactRelationship {
  const base = data as ContactRelationship;
  const rawTopics = Array.isArray(data.topics) ? (data.topics as DocumentData[]) : [];
  const rawFollowUp = data.pendingFollowUp as FollowUpReminder | undefined;
  return {
    ...base,
    firstInteraction: toSafeDate(data.firstInteraction),
    ...interactionFields(data),
    createdAt: toSafeDate(data.createdAt),
    updatedAt: toSafeDate(data.updatedAt),
    topics: rawTopics.map((t) => ({
      ...(t as ContactTopic),
      firstMentioned: toSafeDate(t.firstMentioned),
      lastMentioned: toSafeDate(t.lastMentioned),
    })),
    pendingFollowUp:
      rawFollowUp !== undefined
        ? { ...rawFollowUp, dueDate: toSafeDate(rawFollowUp.dueDate) }
        : undefined,
    lastFollowUpDate:
      data.lastFollowUpDate !== undefined ? toSafeDate(data.lastFollowUpDate) : undefined,
  };
}

async function ensureUserLoaded(userId: string): Promise<void> {
  if (loadedUsers.has(userId)) return;

  const firestore = await getFirestore();
  if (firestore === null) {
    loadedUsers.add(userId);
    return;
  }

  try {
    const snapshot = await firestore
      .collection(CONTACTS_COLLECTION)
      .where('userId', '==', userId)
      .get();

    const contacts = snapshot.docs
      .map((doc) => hydrateContactDoc(doc.data()))
      .sort((a, b) => (b.lastInteraction?.getTime() ?? 0) - (a.lastInteraction?.getTime() ?? 0));

    contactCache.set(userId, contacts);
    loadedUsers.add(userId);
    loadFailures.delete(userId);
    log.debug({ userId, count: contacts.length }, 'Loaded contact relationships');
  } catch (error) {
    log.error({ error: String(error), userId }, 'Failed to load contacts');
    loadFailures.set(userId, String(error));
  }
}

async function persistContact(contact: ContactRelationship): Promise<void> {
  const firestore = await getFirestore();
  if (firestore === null) return;

  try {
    const cleanContact = Object.fromEntries(
      Object.entries(contact).filter(([, v]) => v !== undefined)
    );
    await firestore
      .collection(CONTACTS_COLLECTION)
      .doc(contact.id)
      .set(cleanForFirestore(cleanContact));

    void onContactChange(
      contact.userId,
      contact.id,
      {
        name: contact.name,
        relationship: contact.relationship ?? 'contact',
        notes: contact.topics.map((t) => t.topic).join('; '),
        importantDates: undefined,
        communicationPreference: contact.preferredChannel,
      },
      'update'
    );
  } catch (error) {
    log.error({ error: String(error), contactId: contact.id }, 'Failed to persist contact');
  }
}

async function persistInteraction(interaction: InteractionRecord): Promise<void> {
  const firestore = await getFirestore();
  if (firestore === null) return;

  try {
    await firestore
      .collection(INTERACTIONS_COLLECTION)
      .doc(interaction.id)
      .set(cleanForFirestore(interaction));

    void onContactInteractionChange(
      interaction.userId,
      interaction.id,
      {
        contactName: interaction.contactId,
        interactionType: interaction.type as 'call' | 'message' | 'meeting' | 'email' | 'social',
        summary: interaction.summary ?? '',
        date: interaction.date.toISOString(),
        sentiment: interaction.sentiment,
        followUpNeeded: false,
      },
      'create'
    );
  } catch (error) {
    log.error({ error: String(error) }, 'Failed to persist interaction');
  }
}

export function clearCache(userId?: string): void {
  if (userId !== undefined && userId !== '') {
    contactCache.delete(userId);
    loadedUsers.delete(userId);
    loadFailures.delete(userId);
  } else {
    contactCache.clear();
    loadedUsers.clear();
    loadFailures.clear();
  }
}

/** A removed contact leaves this process's cache and the semantic index (person-removal.ts). */
export function forgetContact(userId: string, contact: ContactRelationship): void {
  clearCache(userId);
  void onContactChange(
    userId,
    contact.id,
    { name: contact.name, relationship: 'contact' },
    'delete'
  );
}

export default {
  getContacts,
  getContact,
  upsertContact,
  recordInteraction,
  setFollowUp,
  completeFollowUp,
  getRelationshipInsights,
  getContactsNeedingAttention,
  searchContacts,
  getContactContext,
  getInteractionHistory,
  getInteractionStats,
  getTopicsToDiscuss,
  clearCache,
};
