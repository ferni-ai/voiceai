/**
 * Pure date-bucket, recurring-date proximity, confidence, and trigger-outcome
 * helpers for Temporal Pattern Detection.
 *
 * @module intelligence/triggers/temporal-date-helpers
 */

import type {
  DayOfWeek,
  SignificantDate,
  TimeOfDayBucket,
  TriggerFiringEvent,
} from './user-trigger-profile.types.js';

export interface TemporalPatternConfig {
  /** Minimum observations before detecting a pattern */
  minObservations: number;
  /** Confidence threshold for including a pattern (0-1) */
  confidenceThreshold: number;
  /** How many days of firing events to keep */
  retentionDays: number;
  /** Minimum multiplier difference to consider a pattern significant */
  minMultiplierDifference: number;
  /** How many days before a date to start detecting approach patterns */
  dateApproachWindowDays: number;
  /** How many days after a date to detect trail patterns */
  dateTrailWindowDays: number;
}

export const DEFAULT_TEMPORAL_CONFIG: TemporalPatternConfig = {
  minObservations: 5,
  confidenceThreshold: 0.6,
  retentionDays: 90,
  minMultiplierDifference: 0.2,
  dateApproachWindowDays: 14,
  dateTrailWindowDays: 7,
};

const DAYS_BY_INDEX: readonly DayOfWeek[] = [
  'sunday',
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
  'saturday',
];

const MS_PER_DAY = 24 * 60 * 60 * 1000;

/** Get day of week from a date. */
export function getDayOfWeek(date: Date): DayOfWeek {
  return DAYS_BY_INDEX[date.getDay()] ?? 'sunday';
}

/** Get time of day bucket from hour. */
export function getTimeOfDayBucket(hour: number): TimeOfDayBucket {
  if (hour >= 0 && hour < 5) return 'late_night';
  if (hour >= 5 && hour < 8) return 'early_morning';
  if (hour >= 8 && hour < 12) return 'morning';
  if (hour >= 12 && hour < 17) return 'afternoon';
  if (hour >= 17 && hour < 21) return 'evening';
  return 'night';
}

function parseMonthDay(dateStr: string): { month: number; day: number } {
  const parts = dateStr.split('-');
  return {
    month: Number.parseInt(parts[1] ?? '1', 10) - 1,
    day: Number.parseInt(parts[2] ?? '1', 10),
  };
}

/** Calculate days until a recurring date (handles year wrap). */
export function daysUntilRecurringDate(date: SignificantDate, fromDate: Date = new Date()): number {
  const { month, day } = parseMonthDay(date.date);
  const normalizedFrom = new Date(fromDate.getFullYear(), fromDate.getMonth(), fromDate.getDate());
  const thisYear = normalizedFrom.getFullYear();

  let nextOccurrence = new Date(thisYear, month, day);
  if (nextOccurrence < normalizedFrom) {
    nextOccurrence = new Date(thisYear + 1, month, day);
  }
  return Math.round((nextOccurrence.getTime() - normalizedFrom.getTime()) / MS_PER_DAY);
}

/** Calculate days since a recurring date last occurred. */
export function daysSinceRecurringDate(date: SignificantDate, fromDate: Date = new Date()): number {
  const { month, day } = parseMonthDay(date.date);
  const normalizedFrom = new Date(fromDate.getFullYear(), fromDate.getMonth(), fromDate.getDate());
  const thisYear = normalizedFrom.getFullYear();

  let lastOccurrence = new Date(thisYear, month, day);
  if (lastOccurrence > normalizedFrom) {
    lastOccurrence = new Date(thisYear - 1, month, day);
  }
  return Math.round((normalizedFrom.getTime() - lastOccurrence.getTime()) / MS_PER_DAY);
}

/** Calculate statistical confidence using simple frequentist approach. */
export function calculateConfidence(observed: number, total: number, expected: number): number {
  if (total < 3) return 0;
  const observedRate = observed / total;
  const expectedRate = expected / total;
  const deviation = Math.abs(observedRate - expectedRate);
  const sampleSizeBonus = Math.min(total / 20, 1);
  return Math.min(deviation * 2 + sampleSizeBonus * 0.5, 1);
}

/** Partition triggers into effective (>=70% engagement) and to-avoid (<=30% engagement). */
export function classifyTriggerOutcomes(bucketEvents: TriggerFiringEvent[]): {
  effectiveTriggers: string[];
  triggersToAvoid: string[];
} {
  const triggerOutcomes = new Map<string, { engaged: number; deflected: number }>();
  for (const event of bucketEvents) {
    const outcomes = triggerOutcomes.get(event.triggerName) ?? { engaged: 0, deflected: 0 };
    if (event.outcome === 'engaged') outcomes.engaged += 1;
    if (event.outcome === 'deflected') outcomes.deflected += 1;
    triggerOutcomes.set(event.triggerName, outcomes);
  }

  const effectiveTriggers: string[] = [];
  const triggersToAvoid: string[] = [];
  for (const [trigger, outcomes] of triggerOutcomes) {
    const total = outcomes.engaged + outcomes.deflected;
    if (total < 3) continue;
    const engagementRate = outcomes.engaged / total;
    if (engagementRate >= 0.7) {
      effectiveTriggers.push(trigger);
    } else if (engagementRate <= 0.3) {
      triggersToAvoid.push(trigger);
    }
  }
  return { effectiveTriggers, triggersToAvoid };
}
