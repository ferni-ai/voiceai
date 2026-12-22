/**
 * Shared Source-Record Port types for Wire 5 (`ONTOLOGY_COMPOUNDING_WIRES=on`).
 * Pure L3 memory-port contracts: zero vendor SDK imports, zero PII in logs.
 *
 * @module memory/ontology/ports/types
 */

type SourceRecordKind =
  | 'healthkit_daily_totals'
  | 'eventkit_call_snapshot'
  | 'contacts_uri_hint'
  | 'place_arrival_geofence'
  | 'google_calendar_snapshot'
  | 'gmail_thread_summary'
  | 'plaid_account_snapshot'
  | 'whoop_recovery_snapshot'
  | 'spotify_listening_snapshot';

interface SourceRecordEnvelope<K extends SourceRecordKind, P> {
  kind: K;
  userId: string;
  observedAtIso: string;
  ephemeral: boolean;
  payload: P;
}

export type SensorPortOutcome<K extends SourceRecordKind, P> =
  { ok: true; record: SourceRecordEnvelope<K, P> } | { ok: false; reason: string };
