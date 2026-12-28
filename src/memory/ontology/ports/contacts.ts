/**
 * Wire 5 — Contacts URI disambiguation Source-Record Port contract.
 *
 * Stores only an opaque URI hash and relationship role tag for entity
 * disambiguation; raw contact names/phones/emails are never logged.
 *
 * @module memory/ontology/ports/contacts
 */

import { createHash } from 'node:crypto';
import { createLogger } from '../../../utils/safe-logger.js';
import type { SensorPortOutcome } from './types.js';

const log = createLogger({ module: 'ContactsSourcePort' });

export interface ContactsUriHintInput {
  kind: 'contacts_uri_hint';
  userId: string;
  observedAtIso: string;
  contactUri: string;
  relationshipRole: 'family' | 'partner' | 'friend' | 'colleague' | 'other';
  disambiguationToken?: string;
}

export interface ContactsUriHintRecord {
  uriSha256: string;
  relationshipRole: ContactsUriHintInput['relationshipRole'];
  hasDisambiguationToken: boolean;
}

export function adaptContactsUriHint(
  input: ContactsUriHintInput
): SensorPortOutcome<'contacts_uri_hint', ContactsUriHintRecord> {
  const trimmed = input.contactUri.trim();
  if (!trimmed) {
    log.warn(
      { event: 'SENSOR_PORT_REJECTED', kind: input.kind, reason: 'missing_contact_uri' },
      'Contacts adapter rejected empty URI'
    );
    return { ok: false, reason: 'missing_contact_uri' };
  }

  const uriSha256 = createHash('sha256').update(trimmed).digest('hex').slice(0, 32);
  const hasDisambiguationToken = Boolean(input.disambiguationToken?.trim());

  log.info(
    {
      event: 'SENSOR_PORT_ADAPTED',
      kind: input.kind,
      relationshipRole: input.relationshipRole,
      hasDisambiguationToken,
    },
    'Contacts URI disambiguation hint adapted'
  );

  return {
    ok: true,
    record: {
      kind: 'contacts_uri_hint',
      userId: input.userId,
      observedAtIso: input.observedAtIso,
      ephemeral: true,
      payload: {
        uriSha256,
        relationshipRole: input.relationshipRole,
        hasDisambiguationToken,
      },
    },
  };
}
