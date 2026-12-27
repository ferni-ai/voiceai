/**
 * Pure Source-Record Port adapters for the remaining 5 external ontology providers:
 * `google_calendar`, `gmail`, `plaid`, `whoop`, and `spotify`.
 *
 * Pure L3 memory-port module: zero Firestore or vendor SDK imports, zero raw PII.
 *
 * @module memory/ontology/ports/external-providers
 */

import type { SensorPortOutcome } from './types.js';

export interface GoogleCalendarSnapshotInput {
  readonly kind: 'google_calendar_snapshot';
  readonly userId: string;
  readonly observedAtIso: string;
  readonly meetingCountToday: number;
  readonly totalMeetingMinutesToday: number;
  readonly backToBackBlocks: number;
}
export interface GoogleCalendarSnapshotRecord {
  readonly meetingCountToday: number;
  readonly totalMeetingMinutesToday: number;
  readonly backToBackBlocks: number;
}

export interface GmailThreadSummaryInput {
  readonly kind: 'gmail_thread_summary';
  readonly userId: string;
  readonly observedAtIso: string;
  readonly awaitingReplyCount: number;
  readonly overdueThreadCount: number;
}
export interface GmailThreadSummaryRecord {
  readonly awaitingReplyCount: number;
  readonly overdueThreadCount: number;
}

export interface PlaidAccountSnapshotInput {
  readonly kind: 'plaid_account_snapshot';
  readonly userId: string;
  readonly observedAtIso: string;
  readonly linkedAccountCount: number;
  readonly monthlyRecurringCount: number;
  readonly spendingAnomalyDetected: boolean;
}
export interface PlaidAccountSnapshotRecord {
  readonly linkedAccountCount: number;
  readonly monthlyRecurringCount: number;
  readonly spendingAnomalyDetected: boolean;
}

export interface WhoopRecoverySnapshotInput {
  readonly kind: 'whoop_recovery_snapshot';
  readonly userId: string;
  readonly observedAtIso: string;
  readonly recoveryScorePct: number;
  readonly sleepHours: number;
  readonly hrvMs?: number;
}
export interface WhoopRecoverySnapshotRecord {
  readonly recoveryScorePct: number;
  readonly sleepHours: number;
  readonly hrvMs: number | null;
}

export interface SpotifyListeningSnapshotInput {
  readonly kind: 'spotify_listening_snapshot';
  readonly userId: string;
  readonly observedAtIso: string;
  readonly topGenre: string;
  readonly valenceScore: number;
}
export interface SpotifyListeningSnapshotRecord {
  readonly topGenre: string;
  readonly valenceScore: number;
}

const clamp = (n: number, min: number, max: number): number =>
  Math.max(min, Math.min(max, Number.isFinite(n) ? n : min));

const validHeader = (userId: string, observedAtIso: string): boolean =>
  Boolean(userId.trim()) && observedAtIso.includes('T') && !Number.isNaN(Date.parse(observedAtIso));

export function adaptGoogleCalendarSnapshot(
  input: GoogleCalendarSnapshotInput
): SensorPortOutcome<'google_calendar_snapshot', GoogleCalendarSnapshotRecord> {
  if (!validHeader(input.userId, input.observedAtIso)) {
    return { ok: false, reason: 'invalid_header' };
  }
  return {
    ok: true,
    record: {
      kind: 'google_calendar_snapshot',
      userId: input.userId,
      observedAtIso: input.observedAtIso,
      ephemeral: false,
      payload: {
        meetingCountToday: Math.round(clamp(input.meetingCountToday, 0, 50)),
        totalMeetingMinutesToday: Math.round(clamp(input.totalMeetingMinutesToday, 0, 1440)),
        backToBackBlocks: Math.round(clamp(input.backToBackBlocks, 0, 30)),
      },
    },
  };
}

export function adaptGmailThreadSummary(
  input: GmailThreadSummaryInput
): SensorPortOutcome<'gmail_thread_summary', GmailThreadSummaryRecord> {
  if (!validHeader(input.userId, input.observedAtIso)) {
    return { ok: false, reason: 'invalid_header' };
  }
  return {
    ok: true,
    record: {
      kind: 'gmail_thread_summary',
      userId: input.userId,
      observedAtIso: input.observedAtIso,
      ephemeral: false,
      payload: {
        awaitingReplyCount: Math.round(clamp(input.awaitingReplyCount, 0, 500)),
        overdueThreadCount: Math.round(clamp(input.overdueThreadCount, 0, 500)),
      },
    },
  };
}

export function adaptPlaidAccountSnapshot(
  input: PlaidAccountSnapshotInput
): SensorPortOutcome<'plaid_account_snapshot', PlaidAccountSnapshotRecord> {
  if (!validHeader(input.userId, input.observedAtIso)) {
    return { ok: false, reason: 'invalid_header' };
  }
  return {
    ok: true,
    record: {
      kind: 'plaid_account_snapshot',
      userId: input.userId,
      observedAtIso: input.observedAtIso,
      ephemeral: false,
      payload: {
        linkedAccountCount: Math.round(clamp(input.linkedAccountCount, 0, 100)),
        monthlyRecurringCount: Math.round(clamp(input.monthlyRecurringCount, 0, 500)),
        spendingAnomalyDetected: Boolean(input.spendingAnomalyDetected),
      },
    },
  };
}

export function adaptWhoopRecoverySnapshot(
  input: WhoopRecoverySnapshotInput
): SensorPortOutcome<'whoop_recovery_snapshot', WhoopRecoverySnapshotRecord> {
  if (!validHeader(input.userId, input.observedAtIso)) {
    return { ok: false, reason: 'invalid_header' };
  }
  return {
    ok: true,
    record: {
      kind: 'whoop_recovery_snapshot',
      userId: input.userId,
      observedAtIso: input.observedAtIso,
      ephemeral: false,
      payload: {
        recoveryScorePct: Math.round(clamp(input.recoveryScorePct, 0, 100)),
        sleepHours: Number(clamp(input.sleepHours, 0, 24).toFixed(2)),
        hrvMs:
          input.hrvMs != null && Number.isFinite(input.hrvMs)
            ? Math.round(clamp(input.hrvMs, 0, 400))
            : null,
      },
    },
  };
}

export function adaptSpotifyListeningSnapshot(
  input: SpotifyListeningSnapshotInput
): SensorPortOutcome<'spotify_listening_snapshot', SpotifyListeningSnapshotRecord> {
  if (!validHeader(input.userId, input.observedAtIso)) {
    return { ok: false, reason: 'invalid_header' };
  }
  return {
    ok: true,
    record: {
      kind: 'spotify_listening_snapshot',
      userId: input.userId,
      observedAtIso: input.observedAtIso,
      ephemeral: true,
      payload: {
        topGenre: input.topGenre.trim().slice(0, 40) || 'unknown',
        valenceScore: Number(clamp(input.valenceScore, 0, 1).toFixed(2)),
      },
    },
  };
}
