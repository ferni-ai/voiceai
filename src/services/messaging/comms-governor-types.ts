/**
 * Pure types for the cross-channel CommsGovernor and zero-PII comms_ledger.
 * Topic and item identifiers are opaque hashes only (never titles, bodies, phones, or emails).
 *
 * @module services/messaging/comms-governor-types
 */
import type { FocusRecord } from './focus.js';

export type CommsChannel = 'sms' | 'push' | 'email' | 'in_app' | 'call';
export type CommsOutcome = 'sent' | 'delivered' | 'replied' | 'ignored' | 'dismissed' | 'failed';
export type CommsPriority = 'urgent' | 'responsive' | 'user_requested' | 'proactive';
export type CommsProactiveFrequency = 'off' | 'light' | 'gentle' | 'normal';

export interface CommsBudgetCaps {
  readonly daily: number;
  readonly weekly: number;
  readonly minSpacingMs: number;
}

export interface CommsQuietWindow {
  readonly startHour: number;
  readonly startMinute: number;
  readonly endHour: number;
  readonly endMinute: number;
}

/** Zero-PII ledger entry stored at `bogle_users/{uid}/comms_ledger/{id}`. */
export interface CommsLedgerEntry {
  readonly id: string;
  readonly channel: CommsChannel;
  readonly sentAt: string;
  readonly outcome: CommsOutcome;
  readonly proactive: boolean;
  readonly topicHash?: string;
  readonly itemHash?: string;
  readonly kind?: string;
  readonly personaId?: string;
  readonly respondedAt?: string;
}

export interface CommsGovernorRequest {
  readonly channel: CommsChannel;
  readonly priority: CommsPriority;
  readonly kind?: string;
  readonly topicHash?: string;
  readonly itemHash?: string;
}

export interface CommsGovernorPrefs {
  readonly proactiveFrequency?: CommsProactiveFrequency;
  readonly tier?: string;
  readonly maxPerDay?: number;
  readonly maxPerWeek?: number;
  readonly minSpacingMs?: number;
  readonly snoozeUntil?: Date;
  readonly quietWindows?: readonly CommsQuietWindow[];
  readonly allowCoastFallback?: boolean;
}

export interface CommsGovernorState {
  readonly now: Date;
  readonly timeZone?: string;
  readonly prefs: CommsGovernorPrefs;
  readonly focus?: FocusRecord;
  readonly entries: readonly CommsLedgerEntry[];
  readonly lastUserInteractionAt?: Date;
}

type CommsDecisionAction = 'allow' | 'hold' | 'drop' | 'step_down';

type CommsDecisionReason =
  | 'ok'
  | 'proactive-off'
  | 'snoozed'
  | 'focus-hold'
  | 'no-timezone'
  | 'quiet-hours'
  | 'daily-cap'
  | 'weekly-cap'
  | 'min-spacing'
  | 'topic-cooldown'
  | 'topic-suppressed'
  | 'non-response-backoff';

export interface CommsDecision {
  readonly action: CommsDecisionAction;
  readonly reason: CommsDecisionReason;
  readonly channel: CommsChannel;
  readonly holdUntil?: Date;
}
