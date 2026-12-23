/**
 * A captured contact in user_contacts and contact_relationships. The person already saved is
 * found by number, then by role ("my dad" finds a father saved under any name or nickname), so
 * a second mention never saves them twice. Two that fit: nothing written (no guessing).
 */

import { errorFields } from '../../utils/error-class.js';
import { createLogger } from '../../utils/safe-logger.js';
import { phoneKey } from '../../services/identity/contacts/contact-phone-keys.js';
import type { Contact } from '../../services/identity/contacts/contacts-management.js';
import { relationshipGroupOf, roleOf, type RelationshipGroup } from './relationship-roles.js';
import type { ContactEntity } from './types.js';

const log = createLogger({ module: 'DataCapture' });

interface SavedRow {
  contactId: string;
  name: string;
  phone?: string;
  notes?: string;
}
type Match = { contact: Contact } | { row: SavedRow };
type ContactsApi = typeof import('../../services/identity/contacts/contacts-management.js');
interface RelationsApi {
  upsertContact: (
    userId: string,
    row: SavedRow & { email?: string; relationship?: RelationshipGroup }
  ) => Promise<unknown>;
}

interface Capture {
  userId: string;
  entity: ContactEntity;
  phone?: string; // the number said, as E.164 (how both stores compare numbers)
  contacts: ContactsApi;
  relations: RelationsApi;
}

/** Saved contacts (and rows only contact_relationships holds) that this mention names. */
function matchesFor(entity: ContactEntity, contacts: Contact[], rows: SavedRow[]): Match[] {
  const ids = new Set(contacts.map((c) => c.id));
  const loose = rows.filter((r) => !ids.has(r.contactId));
  const phone = entity.phone ? phoneKey(entity.phone) : undefined;
  if (phone) {
    const byPhone: Match[] = [
      ...contacts
        .filter((c) => (c.phones ?? []).some((p) => phoneKey(p.number) === phone))
        .map((contact) => ({ contact })),
      ...loose
        .filter((r) => r.phone !== undefined && phoneKey(r.phone) === phone)
        .map((row) => ({ row })),
    ];
    if (byPhone.length > 0) return byPhone.slice(0, 1); // one number is one person
  }
  const role = roleOf(entity.relationship);
  if (!role) return [];
  const named = (c: Contact): boolean =>
    roleOf(c.relationship) === role || (c.nicknames ?? []).some((n) => roleOf(n) === role);
  return [
    ...contacts.filter(named).map((contact) => ({ contact })),
    ...loose
      .filter((r) => roleOf(r.notes) === role || roleOf(r.name) === role)
      .map((row) => ({ row })),
  ];
}

/** Add what was said to the saved contact; the number said last becomes primary. */
async function updateSaved(
  cap: Capture,
  contact: Contact,
  linked: SavedRow | undefined
): Promise<void> {
  const { phone } = cap;
  const phones = contact.phones ?? [];
  const emails = contact.emails ?? [];
  const email = cap.entity.email?.toLowerCase();
  const addPhone = phone && !phones.some((p) => phoneKey(p.number) === phone) ? phone : undefined;
  const addEmail = email && !emails.some((e) => e.address === email) ? email : undefined;
  if (!addPhone && !addEmail) return; // nothing new said: nothing to write
  cap.contacts.updateContact(contact.id, {
    ...(addPhone
      ? {
          phones: [
            ...phones.map((p) => ({ ...p, primary: false })),
            { number: addPhone, type: 'mobile' as const, primary: true },
          ],
        }
      : {}),
    ...(addEmail ? { emails: [...emails, { address: addEmail, type: 'personal' as const }] } : {}),
  });
  log.info(
    { userId: cap.userId, contactId: contact.id },
    '📇 Updated existing contact via data capture'
  );
  if (linked && addPhone) {
    await cap.relations.upsertContact(cap.userId, {
      contactId: contact.id,
      name: linked.name,
      phone: addPhone,
    });
  }
}

/** A new contact, then its contact_relationships row: never a row for a contact not saved. */
async function createNew(cap: Capture): Promise<void> {
  const { entity, userId } = cap;
  const name = entity.name ?? entity.phone ?? '';
  const created = cap.contacts.createContact(userId, {
    displayName: name,
    phone: entity.phone,
    email: entity.email,
    relationship: entity.relationship,
    nicknames: entity.relationship ? [entity.relationship] : undefined,
  });
  log.info(
    {
      userId,
      contactId: created.id,
      relationship: entity.relationship,
      hasPhone: !!entity.phone,
      hasEmail: !!entity.email,
    },
    '📇 Created contact via data capture'
  );
  try {
    await cap.relations.upsertContact(userId, {
      contactId: created.id,
      name,
      phone: entity.phone,
      email: entity.email,
      relationship: relationshipGroupOf(roleOf(entity.relationship)),
      notes: entity.relationship, // the specific role (mother, brother, ...)
    });
    log.info(
      { userId, contactId: created.id, relationship: entity.relationship },
      '📇 Also synced to contact_relationships for telephony'
    );
  } catch (syncErr) {
    log.warn(errorFields(syncErr), 'Failed to sync contact to relationships (non-fatal)');
  }
}

/** Save a captured contact, reusing the saved one it names. */
export async function saveCapturedContact(userId: string, entity: ContactEntity): Promise<void> {
  if (!entity.name && !entity.phone) return; // nobody to name and no number to keep
  const contacts = await import('../../services/contacts.js');
  const relations = await import('../../services/contacts/contact-relationship-service.js');
  const [saved, related] = await Promise.all([
    contacts.loadUserContacts(userId),
    relations.loadContacts(userId),
  ]);
  if (!saved.ok || !related.ok) {
    log.warn({ contactsRead: saved.ok, rowsRead: related.ok }, '📇 Capture skipped: unreadable');
    return; // an unread store looks empty, and creating from empty is how duplicates start
  }
  const matches = matchesFor(entity, saved.contacts, related.contacts);
  if (matches.length > 1) {
    log.info(
      { matches: matches.length, hasPhone: !!entity.phone },
      '📇 Capture skipped: ambiguous'
    );
    return;
  }
  const phone = entity.phone ? phoneKey(entity.phone) : undefined;
  const cap: Capture = { userId, entity, phone, contacts, relations };
  if (matches.length === 0) return createNew(cap);
  const match = matches[0];
  if ('contact' in match) {
    const linked = related.contacts.find((r) => r.contactId === match.contact.id);
    return updateSaved(cap, match.contact, linked);
  }
  const { row } = match;
  if (!phone || (row.phone !== undefined && phoneKey(row.phone) === phone)) return;
  await relations.upsertContact(userId, { contactId: row.contactId, name: row.name, phone });
  log.info({ userId, contactId: row.contactId }, '📇 Updated existing contact via data capture');
}
