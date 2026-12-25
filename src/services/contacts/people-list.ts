/**
 * Everyone in "People You've Told Me About", from both contact stores.
 *
 * The panel read only `contact_relationships` (people added in the panel, and people
 * data capture synced there). The voice agent's addContact tool saves to
 * `user_contacts` and nowhere else, so someone you told Ferni about in a call never
 * showed up in the panel. This reads both stores and returns one list: a person in
 * both appears once, with what was entered in the panel kept as it is and only the
 * gaps filled from the saved contact.
 *
 * @module services/contacts/people-list
 */

import { createHash } from 'node:crypto';
import type { Firestore } from '@google-cloud/firestore';
import { getFirestoreDatabase } from '../../config/environment.js';
import { createLogger } from '../../utils/safe-logger.js';
import { loadUserContacts, type Contact } from '../identity/contacts/contacts-management.js';
import { loadContacts, type ContactRelationship } from './contact-relationship-service.js';
import { RELATIONSHIP_ALIASES } from './relationship-aliases.js';

const log = createLogger({ module: 'people-list' });

async function peopleDb(): Promise<Firestore> {
  const { sharedFirestore } = await import('../../utils/shared-firestore.js');
  return sharedFirestore({
    projectId: process.env.GOOGLE_CLOUD_PROJECT || process.env.GCLOUD_PROJECT,
    databaseId: getFirestoreDatabase(),
  });
}

export type ListedPerson = ContactRelationship & { source?: 'mentioned' };

const SELF_OR_PRONOUN = new Set([
  'user',
  'speaker',
  'me',
  'self',
  'i',
  'he',
  'she',
  'they',
  'him',
  'her',
  'them',
  'it',
  'ferni',
  'assistant',
]);

const RELATIONSHIP_KEY_WORDS = new Set([
  'relationship',
  'relation',
  'family',
  'friend',
  'colleague',
  'coworker',
  'boss',
  'manager',
  'mentor',
  'partner',
  'spouse',
  'wife',
  'husband',
  'girlfriend',
  'boyfriend',
  'fiance',
  'fiancee',
  'mom',
  'mother',
  'dad',
  'father',
  'parent',
  'sister',
  'brother',
  'sibling',
  'son',
  'daughter',
  'child',
  'grandma',
  'grandmother',
  'grandpa',
  'grandfather',
  'aunt',
  'uncle',
  'cousin',
  'niece',
  'nephew',
  'doctor',
  'therapist',
  'neighbor',
  'roommate',
]);

const PERSON_NAME_PATTERN = /^[A-Za-z][A-Za-z'.-]{1,24}(?:\s+[A-Za-z][A-Za-z'.-]{1,24}){0,2}$/;

/** Deterministic id for a voice-mentioned person so GET/DELETE can address them cleanly. */
export function mentionedPersonId(name: string): string {
  const normalized = name.trim().toLowerCase().replace(/\s+/g, ' ');
  return `mentioned_${createHash('sha1').update(normalized).digest('hex').slice(0, 12)}`;
}

function isPersonCandidate(name: string): boolean {
  const trimmed = name.trim();
  if (!trimmed || trimmed.length > 48) return false;
  if (SELF_OR_PRONOUN.has(trimmed.toLowerCase())) return false;
  return PERSON_NAME_PATTERN.test(trimmed);
}

function extractMentionedPerson(
  data: Record<string, unknown>
): { name: string; relationshipText: string; note: string; at?: string } | null {
  if (typeof data.forgottenAt === 'string') return null;
  if (typeof data.confidence === 'number' && data.confidence < 0.4) return null;

  const entityName = String(data.entityName ?? '').trim();
  const key = String(data.key ?? '').trim();
  const value = String(data.value ?? '').trim();
  const factType = String(data.factType ?? '')
    .trim()
    .toLowerCase();
  const category = String(data.category ?? '')
    .trim()
    .toLowerCase();
  const entityType = String(data.entityType ?? '')
    .trim()
    .toLowerCase();
  const keyLower = key.toLowerCase().replace(/_/g, ' ');
  const keyWords = keyLower.split(/\s+/).filter(Boolean);
  const isRelCategory =
    factType === 'relationship' ||
    category === 'person' ||
    category === 'people' ||
    category === 'relationship' ||
    entityType === 'person' ||
    keyWords.some((w) => RELATIONSHIP_KEY_WORDS.has(w));

  if (!isRelCategory) return null;
  const at = typeof data.extractedAt === 'string' ? data.extractedAt : undefined;

  // Shape A: entityName is the person ("Sarah", key: "relationship", value: "sister")
  if (isPersonCandidate(entityName)) {
    const label = key ? `${key.replace(/_/g, ' ')}: ${value}` : value;
    return {
      name: entityName,
      relationshipText: `${key} ${value}`,
      note: label.trim(),
      at,
    };
  }

  // Shape B: entityName is self ("User", key: "sister", value: "Sarah")
  if (
    SELF_OR_PRONOUN.has(entityName.toLowerCase()) &&
    keyWords.some((w) => RELATIONSHIP_KEY_WORDS.has(w)) &&
    isPersonCandidate(value)
  ) {
    return {
      name: value,
      relationshipText: key,
      note: `${key.replace(/_/g, ' ')}: ${value}`,
      at,
    };
  }

  return null;
}

async function loadMentionedPeople(userId: string): Promise<ListedPerson[]> {
  try {
    const [db, { forgottenTopicsOrNull, isForgotten }] = await Promise.all([
      peopleDb(),
      import('../../memory/index.js'),
    ]);
    const col = db.collection('bogle_users').doc(userId).collection('dynamic_facts');
    const [snap, rawTopics] = await Promise.all([
      col.limit(300).get(),
      forgottenTopicsOrNull(userId).catch(() => null),
    ]);
    // Fail closed: if forgotten topics cannot be read, do not surface voice-mentioned people.
    if (rawTopics === null) return [];
    const topics = rawTopics;

    const byName = new Map<
      string,
      { name: string; relationship: RelationshipGroup; notes: string[]; at: Date }
    >();

    for (const doc of snap.docs) {
      const data = doc.data();
      const extracted = extractMentionedPerson(data);
      if (!extracted) continue;
      if (isForgotten(`${extracted.name} ${extracted.note}`, topics)) continue;

      const normName = extracted.name.trim().toLowerCase();
      const group = relationshipGroup(extracted.relationshipText);
      const ts =
        extracted.at && !Number.isNaN(Date.parse(extracted.at))
          ? new Date(extracted.at)
          : new Date(0);
      const existing = byName.get(normName);
      if (!existing) {
        byName.set(normName, {
          name: extracted.name.trim(),
          relationship: group,
          notes: extracted.note ? [extracted.note] : [],
          at: ts,
        });
      } else {
        if (existing.relationship === 'other' && group !== 'other') {
          existing.relationship = group;
        }
        if (
          extracted.note &&
          !existing.notes.includes(extracted.note) &&
          existing.notes.length < 3
        ) {
          existing.notes.push(extracted.note);
        }
        if (ts.getTime() > existing.at.getTime()) {
          existing.at = ts;
        }
      }
    }

    return [...byName.values()].map((p): ListedPerson => {
      const id = mentionedPersonId(p.name);
      return {
        id,
        userId,
        contactId: id,
        name: p.name,
        relationship: p.relationship,
        notes: p.notes.length > 0 ? p.notes.join('; ') : undefined,
        importantDates: [],
        firstInteraction: p.at,
        interactionCount: 0,
        topics: [],
        recentContext: [],
        createdAt: p.at,
        updatedAt: p.at,
        source: 'mentioned',
      };
    });
  } catch (err) {
    log.warn({ error: String(err) }, 'Could not read mentioned people from dynamic_facts');
    return [];
  }
}

type RelationshipGroup = NonNullable<ContactRelationship['relationship']>;

const GROUPS: readonly RelationshipGroup[] = [
  'family',
  'friend',
  'colleague',
  'acquaintance',
  'professional',
  'other',
];

/**
 * The panel group for a free-text relationship ("mother", "my best friend", "Doctor").
 * Whole words only, so "unfriendly" is not a friend.
 */
export function relationshipGroup(text: string | undefined): RelationshipGroup {
  const words = (text ?? '')
    .toLowerCase()
    .split(/[^a-z]+/)
    .filter(Boolean);
  for (const word of words) {
    const group = GROUPS.find((g) => g === word || `${g}s` === word);
    if (group) return group;
    for (const [alias, list] of Object.entries(RELATIONSHIP_ALIASES)) {
      if (list.includes(word)) return alias as RelationshipGroup;
    }
  }
  return 'other';
}

/** Panel-only fields an edit can add to a saved contact (saved-contact-edits.ts) */
const PANEL_FIELDS = [
  'howWeMet',
  'interests',
  'sensitiveTopics',
  'preferredChannel',
  'bestTimeToReach',
  'photo',
  'inMemory',
];

/** A contact the voice agent saved, in the shape the panel reads */
export function fromSavedContact(contact: Contact): ContactRelationship {
  const createdAt = new Date(contact.createdAt);
  const stored = contact as unknown as Record<string, unknown>;
  const panelFields = Object.fromEntries(
    PANEL_FIELDS.filter((key) => stored[key] != null).map((key) => [key, stored[key]])
  );
  return {
    ...panelFields,
    id: contact.id,
    userId: contact.userId,
    contactId: contact.id,
    name: contact.displayName,
    email: contact.emails?.[0]?.address,
    phone: contact.phones?.[0]?.number,
    relationship: relationshipGroup(contact.relationship),
    notes: contact.notes || contact.nicknames?.join(', ') || undefined,
    importantDates: contact.birthday ? [{ date: contact.birthday, type: 'birthday' }] : [],
    // Nothing has been recorded with this person yet: no interactions, no score, and no
    // "last time you talked" unless the contact really carries one
    firstInteraction: createdAt,
    lastInteraction: contact.lastContactedAt ? new Date(contact.lastContactedAt) : undefined,
    interactionCount: 0,
    topics: [],
    recentContext: [],
    createdAt,
    updatedAt: new Date(contact.updatedAt),
  };
}

/** A phone number's last ten digits, as people are matched on it */
export const digits = (phone: string | undefined): string =>
  (phone ?? '').replace(/\D/g, '').slice(-10);

/** The panel's copy and a saved contact are tied by an id link, an email or a phone number */
export function sameDetails(kept: ContactRelationship, saved: ContactRelationship): boolean {
  if (kept.contactId === saved.id) return true; // data capture links them by id
  if (kept.email && saved.email && kept.email.toLowerCase() === saved.email.toLowerCase()) {
    return true;
  }
  return digits(kept.phone).length >= 7 && digits(kept.phone) === digits(saved.phone);
}

/** The panel's copy and a saved contact are one person: id link, then email, phone or name */
export function samePerson(kept: ContactRelationship, saved: ContactRelationship): boolean {
  return (
    sameDetails(kept, saved) || kept.name.trim().toLowerCase() === saved.name.trim().toLowerCase()
  );
}

/** The panel's copy wins; the saved contact only fills what the panel left empty */
function fillGaps(kept: ContactRelationship, saved: ContactRelationship): ContactRelationship {
  const hasBirthday = kept.importantDates?.some((d) => d.type === 'birthday');
  return {
    ...kept,
    email: kept.email ?? saved.email,
    phone: kept.phone ?? saved.phone,
    notes: kept.notes ?? saved.notes,
    importantDates: hasBirthday
      ? kept.importantDates
      : [...(kept.importantDates ?? []), ...(saved.importantDates ?? [])],
  };
}

/** A contact store couldn't be read, so the list is unknown: never answer it as empty */
export class PeopleUnavailableError extends Error {
  constructor(readonly reason: string) {
    super(`Contacts could not be read: ${reason}`);
    this.name = 'PeopleUnavailableError';
  }
}

/**
 * Everyone this person has told Ferni about, from both contact stores plus
 * people naturally mentioned on voice calls (dynamic_facts), each person once.
 * Throws PeopleUnavailableError when either primary contact store couldn't be read.
 */
export async function listPeople(userId: string): Promise<ListedPerson[]> {
  const [kept, saved, mentioned] = await Promise.all([
    loadContacts(userId),
    loadUserContacts(userId),
    loadMentionedPeople(userId),
  ]);
  if (!kept.ok) throw new PeopleUnavailableError(kept.error);
  if (!saved.ok) throw new PeopleUnavailableError(saved.error);
  const people: ListedPerson[] = kept.contacts.map((person) => ({ ...person }));
  const fromCalls: ListedPerson[] = [];
  for (const contact of saved.contacts) {
    const person = fromSavedContact(contact);
    const index = people.findIndex((p) => samePerson(p, person));
    if (index >= 0) people[index] = fillGaps(people[index], person);
    else fromCalls.push(person);
  }
  fromCalls.sort((a, b) => a.name.localeCompare(b.name));

  const merged = [...people, ...fromCalls];
  const seenNames = new Set(merged.map((p) => p.name.trim().toLowerCase()));
  const fromMentions: ListedPerson[] = [];
  for (const person of mentioned) {
    const key = person.name.trim().toLowerCase();
    if (seenNames.has(key)) continue;
    seenNames.add(key);
    fromMentions.push(person);
  }
  fromMentions.sort((a, b) => a.name.localeCompare(b.name));
  return [...merged, ...fromMentions];
}

/** One person by id, contact id or email, from the same merged list the panel shows */
export async function findPerson(userId: string, identifier: string): Promise<ListedPerson | null> {
  const key = identifier.toLowerCase();
  const people = await listPeople(userId);
  return (
    people.find(
      (p) => p.id === identifier || p.contactId === identifier || p.email?.toLowerCase() === key
    ) ?? null
  );
}
