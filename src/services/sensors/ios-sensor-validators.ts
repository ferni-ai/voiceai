/**
 * Privacy validators for non-HealthKit native iOS sensors:
 * - CoreLocation named-place geofences (`home`/`work`/`gym` -> R2 `place_arrival`, no GPS)
 * - Contacts SHA-256 hashed-URI resolution (no raw email/phone/name)
 * - Ephemeral call-only EventKit windows (zero persistence)
 *
 * @module services/sensors/ios-sensor-validators
 */

import { flagOn } from '../../config/env-flag.js';
import { createLogger } from '../../utils/safe-logger.js';

const log = createLogger({ module: 'ios-sensor-validators' });

const HASHED_CONTACT_URI_RE = /^urn:ferni:contact:sha256:[a-f0-9]{64}$/;
const ALLOWED_NAMED_PLACES = new Set(['home', 'work', 'gym'] as const);

type NamedPlaceLabel = 'home' | 'work' | 'gym';

interface PlaceArrivalCue {
  readonly event: 'place_arrival';
  readonly place: NamedPlaceLabel;
  readonly arrivedAtIso: string;
  readonly routingTarget: 'R2';
}

interface HashedContactLookup {
  readonly contactUri: string;
  readonly relationshipHint?: string;
}

interface EphemeralEventSummary {
  readonly startsAtIso: string;
  readonly endsAtIso: string;
  readonly busy: boolean;
  readonly ephemeralOnly: true;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function validatePlaceArrivalCue(
  payload: unknown,
  env: NodeJS.ProcessEnv = process.env
): { ok: true; cue: PlaceArrivalCue } | { ok: false; code: string } {
  if (!flagOn('IOS_SENSOR_PACK', env)) return { ok: false, code: 'disabled' };
  if (!isPlainRecord(payload)) return { ok: false, code: 'invalid_payload' };
  if ('latitude' in payload || 'longitude' in payload || 'coordinates' in payload) {
    log.warn(
      { code: 'raw_coordinates_rejected' },
      'Rejected raw GPS coordinates in place_arrival cue'
    );
    return { ok: false, code: 'raw_coordinates_rejected' };
  }
  const place = payload.place;
  if (typeof place !== 'string' || !ALLOWED_NAMED_PLACES.has(place as NamedPlaceLabel)) {
    return { ok: false, code: 'invalid_place_label' };
  }
  const arrivedAtIso =
    typeof payload.arrivedAtIso === 'string' && !Number.isNaN(Date.parse(payload.arrivedAtIso))
      ? payload.arrivedAtIso
      : '';
  if (!arrivedAtIso) return { ok: false, code: 'invalid_timestamp' };
  log.info({ place, routingTarget: 'R2' }, 'Accepted named-place geofence arrival cue');
  return {
    ok: true,
    cue: {
      event: 'place_arrival',
      place: place as NamedPlaceLabel,
      arrivedAtIso,
      routingTarget: 'R2',
    },
  };
}

export function validateHashedContactLookup(
  payload: unknown,
  env: NodeJS.ProcessEnv = process.env
): { ok: true; lookup: HashedContactLookup } | { ok: false; code: string } {
  if (!flagOn('IOS_SENSOR_PACK', env)) return { ok: false, code: 'disabled' };
  if (!isPlainRecord(payload)) return { ok: false, code: 'invalid_payload' };
  if ('email' in payload || 'phone' in payload || 'fullName' in payload) {
    log.warn({ code: 'raw_contact_pii_rejected' }, 'Rejected raw contact PII in hashed lookup');
    return { ok: false, code: 'raw_contact_pii_rejected' };
  }
  const contactUri = typeof payload.contactUri === 'string' ? payload.contactUri : '';
  if (!HASHED_CONTACT_URI_RE.test(contactUri)) {
    return { ok: false, code: 'invalid_hashed_uri' };
  }
  const relationshipHint =
    typeof payload.relationshipHint === 'string'
      ? payload.relationshipHint.slice(0, 32)
      : undefined;
  return { ok: true, lookup: relationshipHint ? { contactUri, relationshipHint } : { contactUri } };
}

export function validateEphemeralEvents(
  payload: unknown,
  env: NodeJS.ProcessEnv = process.env
): { ok: true; events: readonly EphemeralEventSummary[] } | { ok: false; code: string } {
  if (!flagOn('IOS_SENSOR_PACK', env)) return { ok: false, code: 'disabled' };
  if (!isPlainRecord(payload) || payload.persist === true || !Array.isArray(payload.events)) {
    return { ok: false, code: 'ephemeral_only_violation' };
  }
  const events: EphemeralEventSummary[] = [];
  for (const item of payload.events.slice(0, 24)) {
    if (
      !isPlainRecord(item) ||
      typeof item.startsAtIso !== 'string' ||
      typeof item.endsAtIso !== 'string'
    ) {
      return { ok: false, code: 'invalid_event_window' };
    }
    if (Number.isNaN(Date.parse(item.startsAtIso)) || Number.isNaN(Date.parse(item.endsAtIso))) {
      return { ok: false, code: 'invalid_event_window' };
    }
    events.push({
      startsAtIso: item.startsAtIso,
      endsAtIso: item.endsAtIso,
      busy: item.busy !== false,
      ephemeralOnly: true,
    });
  }
  return { ok: true, events };
}
