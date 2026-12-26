/**
 * Temporal Pattern Detector
 *
 * Phase 3: Temporal Intelligence
 *
 * Thin public facade for trigger-firing event recording and real-time temporal
 * boost calculation. Date helpers, pattern analyzers, and analytics counters
 * live in sibling modules (`temporal-date-helpers.ts`,
 * `temporal-pattern-analyzers.ts`, `temporal-analytics-store.ts`).
 *
 * @module TemporalPatternDetector
 */

import { createLogger } from '../../utils/safe-logger.js';
import {
  getTemporalAnalytics as readTemporalAnalytics,
  recordFiringEventAnalytics,
  recordTemporalBoost,
  resetTemporalAnalytics,
  type TemporalBoostResult,
} from './temporal-analytics-store.js';
import {
  daysSinceRecurringDate,
  daysUntilRecurringDate,
  DEFAULT_TEMPORAL_CONFIG,
  getDayOfWeek,
  getTimeOfDayBucket,
  type TemporalPatternConfig,
} from './temporal-date-helpers.js';
import {
  analyzeDayOfWeekPatterns,
  analyzeRecurringDatePatterns,
  analyzeTemporalPatterns,
  analyzeTimeOfDayPatterns,
} from './temporal-pattern-analyzers.js';
import {
  DEFAULT_TEMPORAL_INTELLIGENCE,
  type DayOfWeekPattern,
  type RecurringDatePattern,
  type SignificantDate,
  type TimeOfDayPattern,
  type TriggerFiringEvent,
  type UserTriggerProfile,
} from './user-trigger-profile.types.js';

export type TemporalAnalytics = Omit<
  ReturnType<typeof readTemporalAnalytics>,
  'byDayOfWeekArray' | 'byTimeOfDayArray'
>;
export type { TemporalBoostResult, TemporalPatternConfig };

/** Get temporal analytics summary. */
export function getTemporalAnalytics(): TemporalAnalytics &
  Pick<ReturnType<typeof readTemporalAnalytics>, 'byDayOfWeekArray' | 'byTimeOfDayArray'> {
  return readTemporalAnalytics();
}

export {
  analyzeDayOfWeekPatterns,
  analyzeRecurringDatePatterns,
  analyzeTemporalPatterns,
  analyzeTimeOfDayPatterns,
  daysSinceRecurringDate,
  daysUntilRecurringDate,
  DEFAULT_TEMPORAL_CONFIG,
  getDayOfWeek,
  getTimeOfDayBucket,
  recordFiringEventAnalytics,
  recordTemporalBoost,
  resetTemporalAnalytics,
};

const log = createLogger({ module: 'temporal-pattern-detector' });

function findNearestDateProximity(
  significantDates: SignificantDate[] | undefined,
  now: Date
): TriggerFiringEvent['dateProximity'] | undefined {
  if (!significantDates || significantDates.length === 0) return undefined;

  let nearestDate: SignificantDate | undefined;
  let nearestDistance = Infinity;
  for (const date of significantDates) {
    if (!date.isRecurring) continue;
    const distance = Math.min(daysUntilRecurringDate(date, now), daysSinceRecurringDate(date, now));
    if (distance < nearestDistance) {
      nearestDistance = distance;
      nearestDate = date;
    }
  }

  if (!nearestDate || nearestDistance > 30) return undefined;
  const daysAway = daysUntilRecurringDate(nearestDate, now);
  return {
    dateId: nearestDate.id,
    daysAway: daysAway <= 15 ? daysAway : -daysSinceRecurringDate(nearestDate, now),
    dateType: nearestDate.type,
  };
}

/** Create a trigger firing event from current context. */
export function createTriggerFiringEvent(
  triggerName: string,
  triggerCategory: string,
  outcome: 'engaged' | 'deflected' | 'neutral' | 'unknown' = 'unknown',
  sessionId?: string,
  significantDates?: SignificantDate[]
): TriggerFiringEvent {
  const now = new Date();
  const hour = now.getHours();
  return {
    timestamp: now,
    triggerName,
    triggerCategory,
    outcome,
    dayOfWeek: getDayOfWeek(now),
    timeOfDay: getTimeOfDayBucket(hour),
    hour,
    sessionId,
    dateProximity: findNearestDateProximity(significantDates, now),
  };
}

/** Add a firing event to the profile and prune old events. */
export function recordFiringEvent(
  profile: UserTriggerProfile,
  event: TriggerFiringEvent,
  config: TemporalPatternConfig = DEFAULT_TEMPORAL_CONFIG
): UserTriggerProfile {
  const intelligence = profile.temporalIntelligence ?? { ...DEFAULT_TEMPORAL_INTELLIGENCE };
  const recentFirings = [...intelligence.recentFirings, event];
  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - config.retentionDays);
  const prunedFirings = recentFirings.filter((e) => e.timestamp >= cutoff);

  log.debug(
    {
      triggerName: event.triggerName,
      dayOfWeek: event.dayOfWeek,
      timeOfDay: event.timeOfDay,
      totalEvents: prunedFirings.length,
    },
    'Recorded trigger firing event'
  );

  return {
    ...profile,
    temporalIntelligence: {
      ...intelligence,
      recentFirings: prunedFirings,
    },
  };
}

function applyBucketPatternToBoost(
  result: TemporalBoostResult,
  pattern: Pick<
    DayOfWeekPattern | TimeOfDayPattern,
    'intensityMultiplier' | 'elevatedCategories' | 'effectiveTriggers' | 'triggersToAvoid'
  >,
  label: string
): void {
  result.overallMultiplier *= pattern.intensityMultiplier;
  for (const elevated of pattern.elevatedCategories) {
    result.categoryBoosts[elevated.category] =
      (result.categoryBoosts[elevated.category] ?? 1.0) * elevated.multiplier;
  }
  for (const trigger of pattern.effectiveTriggers) {
    result.triggerAdjustments.push({
      triggerName: trigger,
      adjustment: 0.2,
      reason: `Works well ${label}`,
    });
  }
  for (const trigger of pattern.triggersToAvoid) {
    result.triggerAdjustments.push({
      triggerName: trigger,
      adjustment: -0.3,
      reason: `Less effective ${label}`,
    });
  }
}

function applySignificantDateProximity(
  result: TemporalBoostResult,
  datePatterns: RecurringDatePattern[],
  significantDates: SignificantDate[],
  currentTime: Date
): void {
  for (const datePattern of datePatterns) {
    const sigDate = significantDates.find((d) => d.id === datePattern.dateId);
    if (!sigDate || !sigDate.isRecurring) continue;

    const daysUntil = daysUntilRecurringDate(sigDate, currentTime);
    if (daysUntil > datePattern.leadTimeDays) continue;

    result.nearSignificantDate = {
      dateId: sigDate.id,
      dateType: sigDate.type,
      daysAway: daysUntil,
      description: sigDate.description,
    };

    for (const elevated of datePattern.elevatedCategories) {
      const proximityBoost = 1 + (1 - daysUntil / datePattern.leadTimeDays) * 0.5;
      result.categoryBoosts[elevated.category] =
        (result.categoryBoosts[elevated.category] ?? 1.0) * elevated.multiplier * proximityBoost;
    }

    if (daysUntil === 0) {
      result.contextNotes.push(`Today is ${sigDate.description}`);
    } else if (daysUntil === 1) {
      result.contextNotes.push(`Tomorrow is ${sigDate.description}`);
    } else {
      result.contextNotes.push(`${sigDate.description} is in ${daysUntil} days`);
    }
    break;
  }
}

/** Calculate temporal boost based on current time and user's patterns. */
export function calculateTemporalBoost(
  profile: UserTriggerProfile,
  currentTime: Date = new Date()
): TemporalBoostResult {
  const result: TemporalBoostResult = {
    overallMultiplier: 1.0,
    categoryBoosts: {},
    triggerAdjustments: [],
    contextNotes: [],
  };

  const intelligence = profile.temporalIntelligence;
  if (!intelligence || intelligence.overallConfidence < 0.3) {
    return result;
  }

  const currentDay = getDayOfWeek(currentTime);
  const currentTimeBucket = getTimeOfDayBucket(currentTime.getHours());

  const dayPattern = intelligence.dayPatterns.find((p) => p.day === currentDay);
  if (dayPattern) {
    applyBucketPatternToBoost(result, dayPattern, `on ${currentDay}s`);
  }

  const timePattern = intelligence.timePatterns.find((p) => p.timeBucket === currentTimeBucket);
  if (timePattern) {
    applyBucketPatternToBoost(result, timePattern, `during ${currentTimeBucket.replace('_', ' ')}`);
    if (timePattern.commonTopics.length > 0) {
      result.contextNotes.push(
        `Common topics at this time: ${timePattern.commonTopics.join(', ')}`
      );
    }
  }

  applySignificantDateProximity(
    result,
    intelligence.datePatterns,
    profile.significantDates,
    currentTime
  );

  result.overallMultiplier = Math.min(Math.max(result.overallMultiplier, 0.5), 2.0);
  log.debug(
    {
      day: currentDay,
      time: currentTimeBucket,
      overallMultiplier: result.overallMultiplier,
      categoryBoostCount: Object.keys(result.categoryBoosts).length,
      nearDate: result.nearSignificantDate?.description,
    },
    'Calculated temporal boost'
  );
  return result;
}

export default {
  DEFAULT_TEMPORAL_CONFIG,
  getDayOfWeek,
  getTimeOfDayBucket,
  daysUntilRecurringDate,
  daysSinceRecurringDate,
  createTriggerFiringEvent,
  recordFiringEvent,
  analyzeDayOfWeekPatterns,
  analyzeTimeOfDayPatterns,
  analyzeRecurringDatePatterns,
  analyzeTemporalPatterns,
  calculateTemporalBoost,
  recordTemporalBoost,
  recordFiringEventAnalytics,
  getTemporalAnalytics,
  resetTemporalAnalytics,
};
