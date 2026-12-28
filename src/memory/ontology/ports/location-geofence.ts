/**
 * Wire 5 — R2 `place_arrival` named-place geofence Source-Record Port contract.
 *
 * Restricted to coarse named-place geofence arrival events (`home`, `work`,
 * `gym`, `custom_named`). Fails closed if raw GPS coordinates are supplied
 * without a named place; never logs coordinates or street addresses.
 *
 * @module memory/ontology/ports/location-geofence
 */

import { createLogger } from '../../../utils/safe-logger.js';
import type { SensorPortOutcome } from './types.js';

const log = createLogger({ module: 'LocationGeofencePort' });

type NamedPlaceKind = 'home' | 'work' | 'gym' | 'custom_named';

export interface PlaceArrivalGeofenceInput {
  kind: 'place_arrival_geofence';
  userId: string;
  observedAtIso: string;
  eventType: 'place_arrival';
  placeId: string;
  placeKind: NamedPlaceKind;
  /** Must be false/absent: raw continuous GPS trails are forbidden. */
  rawCoordinatesProvided?: boolean;
}

export interface PlaceArrivalGeofenceRecord {
  eventType: 'place_arrival';
  placeId: string;
  placeKind: NamedPlaceKind;
}

const ALLOWED_PLACE_KINDS: ReadonlySet<string> = new Set(['home', 'work', 'gym', 'custom_named']);

export function adaptPlaceArrivalEvent(
  input: PlaceArrivalGeofenceInput
): SensorPortOutcome<'place_arrival_geofence', PlaceArrivalGeofenceRecord> {
  if (input.rawCoordinatesProvided === true) {
    log.warn(
      { event: 'SENSOR_PORT_REJECTED', kind: input.kind, reason: 'raw_coordinates_forbidden' },
      'Geofence adapter rejected raw coordinates'
    );
    return { ok: false, reason: 'raw_coordinates_forbidden' };
  }
  if (input.eventType !== 'place_arrival' || !ALLOWED_PLACE_KINDS.has(input.placeKind)) {
    log.warn(
      { event: 'SENSOR_PORT_REJECTED', kind: input.kind, reason: 'invalid_place_event' },
      'Geofence adapter rejected invalid place event'
    );
    return { ok: false, reason: 'invalid_place_event' };
  }
  const placeId = input.placeId.trim();
  if (!placeId) {
    log.warn(
      { event: 'SENSOR_PORT_REJECTED', kind: input.kind, reason: 'missing_place_id' },
      'Geofence adapter rejected missing placeId'
    );
    return { ok: false, reason: 'missing_place_id' };
  }

  log.info(
    {
      event: 'SENSOR_PORT_ADAPTED',
      kind: input.kind,
      eventType: input.eventType,
      placeKind: input.placeKind,
    },
    'Named-place geofence arrival adapted'
  );

  return {
    ok: true,
    record: {
      kind: 'place_arrival_geofence',
      userId: input.userId,
      observedAtIso: input.observedAtIso,
      ephemeral: true,
      payload: {
        eventType: input.eventType,
        placeId,
        placeKind: input.placeKind,
      },
    },
  };
}
