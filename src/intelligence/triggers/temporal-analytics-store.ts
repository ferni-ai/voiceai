/**
 * In-memory temporal boost & firing-event analytics counters.
 *
 * @module intelligence/triggers/temporal-analytics-store
 */

import type {
  DayOfWeek,
  TimeOfDayBucket,
  TriggerFiringEvent,
} from './user-trigger-profile.types.js';

/** Result of calculating temporal boost. */
export interface TemporalBoostResult {
  overallMultiplier: number;
  categoryBoosts: Record<string, number>;
  triggerAdjustments: Array<{
    triggerName: string;
    adjustment: number;
    reason: string;
  }>;
  contextNotes: string[];
  nearSignificantDate?: {
    dateId: string;
    dateType: string;
    daysAway: number;
    description: string;
  };
}

/** Analytics for temporal pattern detection. */
interface TemporalAnalytics {
  totalBoostCalculations: number;
  nearSignificantDateBoosts: number;
  averageMultiplier: number;
  byDayOfWeek: Record<DayOfWeek, number>;
  byTimeOfDay: Record<TimeOfDayBucket, number>;
  totalFiringEvents: number;
  outcomeDistribution: Record<'engaged' | 'deflected' | 'neutral' | 'unknown', number>;
  averageProcessingMs: number;
}

function createEmptyAnalytics(): TemporalAnalytics {
  return {
    totalBoostCalculations: 0,
    nearSignificantDateBoosts: 0,
    averageMultiplier: 0,
    byDayOfWeek: {
      monday: 0,
      tuesday: 0,
      wednesday: 0,
      thursday: 0,
      friday: 0,
      saturday: 0,
      sunday: 0,
    },
    byTimeOfDay: {
      late_night: 0,
      early_morning: 0,
      morning: 0,
      afternoon: 0,
      evening: 0,
      night: 0,
    },
    totalFiringEvents: 0,
    outcomeDistribution: { engaged: 0, deflected: 0, neutral: 0, unknown: 0 },
    averageProcessingMs: 0,
  };
}

let temporalAnalytics: TemporalAnalytics = createEmptyAnalytics();
let totalMultiplier = 0;
let totalProcessingTime = 0;

/** Record temporal boost calculation for analytics. */
export function recordTemporalBoost(
  result: TemporalBoostResult,
  dayOfWeek: DayOfWeek,
  timeOfDay: TimeOfDayBucket,
  processingMs: number
): void {
  temporalAnalytics.totalBoostCalculations += 1;
  totalMultiplier += result.overallMultiplier;
  temporalAnalytics.averageMultiplier = totalMultiplier / temporalAnalytics.totalBoostCalculations;

  if (result.nearSignificantDate) {
    temporalAnalytics.nearSignificantDateBoosts += 1;
  }

  temporalAnalytics.byDayOfWeek[dayOfWeek] += 1;
  temporalAnalytics.byTimeOfDay[timeOfDay] += 1;

  totalProcessingTime += processingMs;
  temporalAnalytics.averageProcessingMs =
    totalProcessingTime / temporalAnalytics.totalBoostCalculations;
}

/** Record trigger firing event for analytics. */
export function recordFiringEventAnalytics(event: TriggerFiringEvent): void {
  temporalAnalytics.totalFiringEvents += 1;
  temporalAnalytics.outcomeDistribution[event.outcome] += 1;
}

/** Get temporal analytics summary. */
export function getTemporalAnalytics(): TemporalAnalytics & {
  byDayOfWeekArray: Array<{ day: DayOfWeek; count: number }>;
  byTimeOfDayArray: Array<{ bucket: TimeOfDayBucket; count: number }>;
} {
  return {
    ...temporalAnalytics,
    byDayOfWeekArray: Object.entries(temporalAnalytics.byDayOfWeek).map(([day, count]) => ({
      day: day as DayOfWeek,
      count,
    })),
    byTimeOfDayArray: Object.entries(temporalAnalytics.byTimeOfDay).map(([bucket, count]) => ({
      bucket: bucket as TimeOfDayBucket,
      count,
    })),
  };
}

/** Reset temporal analytics (for testing). */
export function resetTemporalAnalytics(): void {
  temporalAnalytics = createEmptyAnalytics();
  totalMultiplier = 0;
  totalProcessingTime = 0;
}
