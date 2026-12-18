/**
 * What getContactInfo, the always-on contact tool, answers.
 *
 * It read only the relationship store (contact_relationships: interactions, topics, follow-ups),
 * which holds no phone numbers, while the numbers a caller gives Ferni are saved in the address
 * book (user_contacts). So "what's my mom's new number?" could never be answered: on the nightly
 * held-out recall eval the "newest value wins" questions scored 0 of 3 every night from
 * 2026-11-24 to 2026-12-15, each reply a version of "I don't have that number saved", with the
 * new number in the address book.
 *
 * CONTACT_INFO_SAVED_NUMBERS=on (off by default) adds the address book: the person's saved
 * number and email, from the most recently saved matching record, so a new number wins over an
 * older duplicate. Forgotten details are left off (rememberedContacts). Off, the reply is
 * exactly as before.
 *
 * @module tools/domains/communication/contact-info-reply
 */
import { flagOn, type Env } from '../../../config/env-flag.js';
import {
  formatPhoneForDisplay,
  type Contact,
} from '../../../services/identity/contacts/contacts-management.js';
import { isMemberIdentity } from '../../../services/identity/member-identity.js';
import { isUnverifiedUserId } from '../../../services/identity/unverified-user-id.js';
import { primaryPhone } from '../../scheduling/remembered-contacts.js';

export interface ContactInfoDeps {
  relationships: (userId: string, name: string) => Promise<Array<{ contactId: string; name: string }>>; // prettier-ignore
  context: (userId: string, contactId: string) => Promise<string | null>;
  addressBook: (userId: string, name: string) => Promise<Contact[]>;
}

export function contactInfoSavedNumbersOn(env: Env = process.env): boolean {
  return flagOn('CONTACT_INFO_SAVED_NUMBERS', env);
}

export const CONTACT_INFO_DESCRIPTION = 'Get detailed information about a specific contact.';
export const CONTACT_INFO_DESCRIPTION_WITH_NUMBERS =
  "Get detailed information about a specific contact, including the phone number and email saved for them. Use it when the caller asks for someone's number or email, before saying you don't have it.";

/** The fixed start of the line that carries a saved number (house-facts grounding reads it). */
const SAVED_CONTACT_PREFIX = 'Saved in their contacts: ';

/**
 * The saved number and email from the address-book line of a getContactInfo output (the text
 * between the prefix and the first ". ", never the name), so a reply may read them back under
 * HOUSE_FACTS (grounded-addresses.ts). With the flag on, contactInfoReply puts that line
 * first and folds everything else (relationship notes, an echoed name) onto one line after
 * it, so only the first line can be the address book's. Empty with the flag off.
 */
export function savedContactLines(output: string, env: Env = process.env): string {
  if (!contactInfoSavedNumbersOn(env)) return '';
  const [first = ''] = output.split('\n', 1);
  if (!first.startsWith(SAVED_CONTACT_PREFIX)) return '';
  return first.slice(SAVED_CONTACT_PREFIX.length).split('. ', 1)[0] ?? '';
}

/** Untrusted text on one line, never starting like the address-book line. */
function folded(text: string): string {
  const line = text.replace(/\s*\n\s*/g, ' ');
  return line.startsWith(SAVED_CONTACT_PREFIX) ? `Note: ${line}` : line;
}

const time = (d: unknown): number => (d instanceof Date ? d.getTime() : new Date(String(d)).getTime() || 0); // prettier-ignore

/** The saved number and email of the most recently saved match, or null. */
function savedDetailsLine(matches: readonly Contact[]): string | null {
  const c = [...matches].sort((a, b) => time(b.updatedAt) - time(a.updatedAt))[0];
  if (!c) return null;
  const phone = primaryPhone(c);
  const email = c.emails.find((e) => e.primary) ?? c.emails[0];
  if (!phone && !email) return null;
  const who = `${c.displayName}${c.relationship ? ` (${c.relationship})` : ''}`.replace(
    /\s+/g,
    ' '
  );
  const parts = [
    phone && `number ${formatPhoneForDisplay(phone.number)}`,
    email && `email ${email.address}`,
  ].filter(Boolean);
  return `${SAVED_CONTACT_PREFIX}${parts.join(', ')}. That's ${who}, the current one; read it back if they ask.`;
}

/** Only a verified member's own address book is read: no placeholder, anon:, phone: or device: id. */
const canReadBook = (userId: string): boolean =>
  isMemberIdentity(userId) && !isUnverifiedUserId(userId);

/** getContactInfo's reply for `name`. */
export async function contactInfoReply(
  userId: string | undefined,
  name: string,
  deps: ContactInfoDeps,
  env: Env = process.env
): Promise<string> {
  if (!userId) return 'I need to know who you are.';
  const [matches, book] = await Promise.all([
    deps.relationships(userId, name),
    contactInfoSavedNumbersOn(env) && canReadBook(userId) ? deps.addressBook(userId, name) : null,
  ]);
  const contact = matches[0];
  const context = contact ? await deps.context(userId, contact.contactId) : null;
  const relationshipReply = contact
    ? context || `Found ${contact.name} but no detailed context available.`
    : `I don't have any information about "${name}" in your contacts.`;
  if (!contactInfoSavedNumbersOn(env)) return relationshipReply;
  // Flag on, untrusted text is always folded, also when the book is not read (a non-member):
  // a note that starts like the address-book line must never be read as one.
  if (!book) return folded(relationshipReply);
  const saved = savedDetailsLine(book);
  if (!saved) return folded(relationshipReply);
  return context ? `${saved}\n${folded(context)}` : saved;
}
