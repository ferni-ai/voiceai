/**
 * Contacts Source-Record Port for `ExternalUriLink` identity resolution (iOS & Google Contacts).
 *
 * Source-record invariant (§4.2): produces canonical `ExternalUriLink` anchors and
 * disambiguation labels for `person` entities without copying raw phone numbers or email
 * addresses into `facts` or logs (`C1` guard).
 *
 * Strictly gated by `ONTOLOGY_MAPPERS` (off -> zero reads, zero writes).
 * Pure port module: zero Firestore imports.
 *
 * @module memory/ontology/ports/contacts
 */

import type { Env } from '../../../config/env-flag.js';
import { createLogger } from '../../../utils/safe-logger.js';
import { toE164 } from '../../domain/contact-data.js';
import { resolveEntityKey } from '../domain/entity-hygiene.js';
import type { EntityId, ExternalUriLink } from '../domain/ids.js';
import { deriveEntityId } from '../use-cases/entity-writer.js';
import { isValidMemberUserId } from '../use-cases/entity-redirect.js';
import { clipText, ontologyMappersEnabled } from '../mapping/shared.js';

const log = createLogger({ module: 'ontology-port-contacts' });

export type ContactsProvider = 'ios_contacts' | 'google_contacts';

export interface RawContactRecord {
  readonly contactId: string;
  readonly provider: ContactsProvider;
  readonly displayName: string;
  readonly relationshipHint?: string;
  readonly organizationHint?: string;
  readonly phone?: string;
  readonly email?: string;
}

export interface ContactsLookupQuery {
  readonly name?: string;
  readonly phone?: string;
  readonly limit?: number;
}

/** Read-only source port implemented by iOS Contacts or Google Contacts adapters. */
export interface ContactsSourcePort {
  readonly provider: ContactsProvider;
  readonly findContacts: (
    userId: string,
    query: ContactsLookupQuery
  ) => Promise<readonly RawContactRecord[]>;
}

export interface ResolvedContactLink {
  readonly contactId: string;
  readonly candidateEntityId: EntityId;
  readonly canonicalKey: string;
  readonly disambiguationLabel: string;
  readonly externalUriLink: ExternalUriLink;
  readonly hasDialablePhone: boolean;
  readonly hasEmail: boolean;
}

export interface ContactsResolveOptions {
  readonly minorHeld?: boolean;
  readonly now?: Date;
}

export type ContactsResolveResult =
  | {
      readonly ok: true;
      readonly provider: ContactsProvider;
      readonly persistedToFacts: 0;
      readonly links: readonly ResolvedContactLink[];
    }
  | {
      readonly ok: false;
      readonly reason: 'disabled' | 'not_member' | 'minor_held';
      readonly persistedToFacts: 0;
      readonly links: readonly [];
    };

function buildDisambiguationLabel(record: RawContactRecord): string {
  const base = clipText(record.displayName, 80);
  if (record.relationshipHint?.trim()) {
    return clipText(`${base} (${record.relationshipHint.trim()})`, 120);
  }
  if (record.organizationHint?.trim()) {
    return clipText(`${base} (${record.organizationHint.trim()})`, 120);
  }
  return base;
}

/**
 * Resolves consented contacts into `ExternalUriLink` anchors for entity disambiguation.
 * Normalizes phone numbers via `toE164` for matching only; never emits raw contact PII into `facts` or logs.
 */
export async function resolveContactExternalUriLinks(
  port: ContactsSourcePort,
  userId: string,
  query: ContactsLookupQuery,
  opts: ContactsResolveOptions = {},
  env: Env = process.env
): Promise<ContactsResolveResult> {
  if (!ontologyMappersEnabled(env)) {
    return { ok: false, reason: 'disabled', persistedToFacts: 0, links: [] };
  }
  if (!isValidMemberUserId(userId)) {
    return { ok: false, reason: 'not_member', persistedToFacts: 0, links: [] };
  }
  if (opts.minorHeld) {
    return { ok: false, reason: 'minor_held', persistedToFacts: 0, links: [] };
  }

  const normalizedPhone = query.phone ? (toE164(query.phone) ?? undefined) : undefined;
  const rawRecords = await port.findContacts(userId, {
    ...(query.name ? { name: query.name.trim() } : {}),
    ...(normalizedPhone ? { phone: normalizedPhone } : {}),
    ...(query.limit !== undefined ? { limit: query.limit } : {}),
  });

  const nowIso = (opts.now ?? new Date()).toISOString();
  const links: ResolvedContactLink[] = [];

  for (const record of rawRecords) {
    if (!record.contactId.trim() || !record.displayName.trim()) continue;
    const canonicalKey = resolveEntityKey('person', record.displayName);
    if (!canonicalKey) continue;

    const e164 = record.phone ? toE164(record.phone) : null;
    const confidence =
      normalizedPhone && e164 === normalizedPhone
        ? 0.98
        : record.relationshipHint
          ? 0.9
          : 0.8;

    const safeId = record.contactId.replace(/[^\w:.@-]/g, '_').slice(0, 120);
    links.push({
      contactId: record.contactId,
      candidateEntityId: deriveEntityId('person', canonicalKey),
      canonicalKey,
      disambiguationLabel: buildDisambiguationLabel(record),
      externalUriLink: {
        uri: `uri:contacts:${record.provider}:${safeId}`,
        provider: 'contacts',
        linkedAt: nowIso,
        confidence,
      },
      hasDialablePhone: e164 !== null,
      hasEmail: typeof record.email === 'string' && record.email.includes('@'),
    });
  }

  log.debug(
    { uid: userId, provider: port.provider, matchCount: links.length },
    'Resolved contact ExternalUriLink anchors'
  );

  return {
    ok: true,
    provider: port.provider,
    persistedToFacts: 0,
    links,
  };
}
