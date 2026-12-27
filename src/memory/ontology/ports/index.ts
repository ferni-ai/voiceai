/**
 * Public entrypoint for Wire 5 Source-Record Port sensor adapters
 * (`W7` HealthKit daily totals, EventKit, Contacts, `R2` `place_arrival`).
 *
 * @module memory/ontology/ports
 */

import { flagOn, type Env } from '../../../config/env-flag.js';
import {
  adaptEventKitSnapshot,
  type EventKitSnapshotInput,
  type EventKitSnapshotRecord,
} from './calendar.js';
import {
  adaptContactsUriHint,
  type ContactsUriHintInput,
  type ContactsUriHintRecord,
} from './contacts.js';
import {
  adaptPlaceArrivalEvent,
  type PlaceArrivalGeofenceInput,
  type PlaceArrivalGeofenceRecord,
} from './location-geofence.js';
import type { SensorPortOutcome } from './types.js';
import {
  adaptHealthKitDailyTotals,
  type HealthKitDailyTotalsInput,
  type HealthKitDailyTotalsRecord,
} from './wellness.js';
import {
  adaptGoogleCalendarSnapshot,
  adaptGmailThreadSummary,
  adaptPlaidAccountSnapshot,
  adaptWhoopRecoverySnapshot,
  adaptSpotifyListeningSnapshot,
  type GoogleCalendarSnapshotInput,
  type GoogleCalendarSnapshotRecord,
  type GmailThreadSummaryInput,
  type GmailThreadSummaryRecord,
  type PlaidAccountSnapshotInput,
  type PlaidAccountSnapshotRecord,
  type WhoopRecoverySnapshotInput,
  type WhoopRecoverySnapshotRecord,
  type SpotifyListeningSnapshotInput,
  type SpotifyListeningSnapshotRecord,
} from './external-providers.js';

export type SensorPortPayload =
  | HealthKitDailyTotalsInput
  | EventKitSnapshotInput
  | ContactsUriHintInput
  | PlaceArrivalGeofenceInput
  | GoogleCalendarSnapshotInput
  | GmailThreadSummaryInput
  | PlaidAccountSnapshotInput
  | WhoopRecoverySnapshotInput
  | SpotifyListeningSnapshotInput;

export type AdaptedSensorOutcome =
  | SensorPortOutcome<'healthkit_daily_totals', HealthKitDailyTotalsRecord>
  | SensorPortOutcome<'eventkit_call_snapshot', EventKitSnapshotRecord>
  | SensorPortOutcome<'contacts_uri_hint', ContactsUriHintRecord>
  | SensorPortOutcome<'place_arrival_geofence', PlaceArrivalGeofenceRecord>
  | SensorPortOutcome<'google_calendar_snapshot', GoogleCalendarSnapshotRecord>
  | SensorPortOutcome<'gmail_thread_summary', GmailThreadSummaryRecord>
  | SensorPortOutcome<'plaid_account_snapshot', PlaidAccountSnapshotRecord>
  | SensorPortOutcome<'whoop_recovery_snapshot', WhoopRecoverySnapshotRecord>
  | SensorPortOutcome<'spotify_listening_snapshot', SpotifyListeningSnapshotRecord>;

/**
 * Adapt any supported sensor payload into a normalized Source-Record envelope.
 * Fails closed with `flag_off` when ONTOLOGY_COMPOUNDING_WIRES is off.
 */
export function adaptSensorSourceRecord(
  payload: SensorPortPayload,
  env: Env = process.env
): AdaptedSensorOutcome {
  if (!flagOn('ONTOLOGY_COMPOUNDING_WIRES', env)) {
    return { ok: false, reason: 'flag_off' };
  }
  switch (payload.kind) {
    case 'healthkit_daily_totals':
      return adaptHealthKitDailyTotals(payload);
    case 'eventkit_call_snapshot':
      return adaptEventKitSnapshot(payload);
    case 'contacts_uri_hint':
      return adaptContactsUriHint(payload);
    case 'place_arrival_geofence':
      return adaptPlaceArrivalEvent(payload);
    case 'google_calendar_snapshot':
      return adaptGoogleCalendarSnapshot(payload);
    case 'gmail_thread_summary':
      return adaptGmailThreadSummary(payload);
    case 'plaid_account_snapshot':
      return adaptPlaidAccountSnapshot(payload);
    case 'whoop_recovery_snapshot':
      return adaptWhoopRecoverySnapshot(payload);
    case 'spotify_listening_snapshot':
      return adaptSpotifyListeningSnapshot(payload);
  }
}
