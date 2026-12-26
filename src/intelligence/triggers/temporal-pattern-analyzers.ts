/**
 * Day-of-week, time-of-day, and recurring-date pattern analyzers.
 *
 * @module intelligence/triggers/temporal-pattern-analyzers
 */

import { createLogger } from '../../utils/safe-logger.js';
import {
  calculateConfidence,
  classifyTriggerOutcomes,
  DEFAULT_TEMPORAL_CONFIG,
  type TemporalPatternConfig,
} from './temporal-date-helpers.js';
import {
  DEFAULT_TEMPORAL_INTELLIGENCE,
  type DayOfWeek,
  type DayOfWeekPattern,
  type RecurringDatePattern,
  type SignificantDate,
  type TemporalIntelligence,
  type TimeOfDayBucket,
  type TimeOfDayPattern,
  type TriggerFiringEvent,
  type UserTriggerProfile,
} from './user-trigger-profile.types.js';

const log = createLogger({ module: 'temporal-pattern-detector' });

const ORDERED_DAYS: readonly DayOfWeek[] = [
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
  'saturday',
  'sunday',
];

const ORDERED_TIME_BUCKETS: readonly TimeOfDayBucket[] = [
  'late_night',
  'early_morning',
  'morning',
  'afternoon',
  'evening',
  'night',
];

const EMOTIONAL_CATEGORIES = new Set(['emotional', 'grief', 'anxiety']);

interface ElevatedCategory {
  category: string;
  multiplier: number;
  confidence: number;
  observations: number;
}

function computeElevatedCategories(
  categoryCount: Map<string, number>,
  totalInBucket: number,
  totalEvents: number,
  avgEventsPerBucket: number,
  config: TemporalPatternConfig
): ElevatedCategory[] {
  const elevated: ElevatedCategory[] = [];
  for (const [category, count] of categoryCount) {
    const expected = avgEventsPerBucket * (count / totalEvents);
    const multiplier = count / Math.max(expected, 1);
    if (multiplier < 1 + config.minMultiplierDifference) continue;
    const confidence = calculateConfidence(count, totalInBucket, expected);
    if (confidence >= config.confidenceThreshold) {
      elevated.push({
        category,
        multiplier: Math.round(multiplier * 100) / 100,
        confidence: Math.round(confidence * 100) / 100,
        observations: count,
      });
    }
  }
  return elevated;
}

function countCategories(events: TriggerFiringEvent[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const event of events) {
    counts.set(event.triggerCategory, (counts.get(event.triggerCategory) ?? 0) + 1);
  }
  return counts;
}

/** Analyze day-of-week patterns from firing events. */
export function analyzeDayOfWeekPatterns(
  events: TriggerFiringEvent[],
  config: TemporalPatternConfig = DEFAULT_TEMPORAL_CONFIG
): DayOfWeekPattern[] {
  if (events.length < config.minObservations) return [];

  const eventsByDay = new Map<DayOfWeek, TriggerFiringEvent[]>(
    ORDERED_DAYS.map((day) => [day, []])
  );
  for (const event of events) {
    eventsByDay.get(event.dayOfWeek)?.push(event);
  }

  const avgEventsPerDay = events.length / 7;
  const patterns: DayOfWeekPattern[] = [];
  for (const day of ORDERED_DAYS) {
    const dayEvents = eventsByDay.get(day) ?? [];
    if (dayEvents.length === 0) continue;
    const categoryCount = countCategories(dayEvents);
    const { effectiveTriggers, triggersToAvoid } = classifyTriggerOutcomes(dayEvents);
    patterns.push({
      day,
      elevatedCategories: computeElevatedCategories(
        categoryCount,
        dayEvents.length,
        events.length,
        avgEventsPerDay,
        config
      ),
      intensityMultiplier:
        Math.round(Math.max(dayEvents.length / avgEventsPerDay, 0.5) * 100) / 100,
      effectiveTriggers,
      triggersToAvoid,
    });
  }
  log.debug(
    { patternCount: patterns.length, eventCount: events.length },
    'Analyzed day-of-week patterns'
  );
  return patterns;
}

/** Analyze time-of-day patterns from firing events. */
export function analyzeTimeOfDayPatterns(
  events: TriggerFiringEvent[],
  config: TemporalPatternConfig = DEFAULT_TEMPORAL_CONFIG
): TimeOfDayPattern[] {
  if (events.length < config.minObservations) return [];

  const eventsByTime = new Map<TimeOfDayBucket, TriggerFiringEvent[]>(
    ORDERED_TIME_BUCKETS.map((bucket) => [bucket, []])
  );
  for (const event of events) eventsByTime.get(event.timeOfDay)?.push(event);

  const avgEventsPerBucket = events.length / 6;
  const patterns: TimeOfDayPattern[] = [];
  for (const bucket of ORDERED_TIME_BUCKETS) {
    const bucketEvents = eventsByTime.get(bucket) ?? [];
    if (bucketEvents.length === 0) continue;
    const categoryCount = countCategories(bucketEvents);
    const { effectiveTriggers, triggersToAvoid } = classifyTriggerOutcomes(bucketEvents);
    patterns.push({
      timeBucket: bucket,
      elevatedCategories: computeElevatedCategories(
        categoryCount,
        bucketEvents.length,
        events.length,
        avgEventsPerBucket,
        config
      ),
      intensityMultiplier:
        Math.round(Math.max(bucketEvents.length / avgEventsPerBucket, 0.5) * 100) / 100,
      effectiveTriggers,
      triggersToAvoid,
      commonTopics: [...categoryCount.keys()].slice(0, 5),
    });
  }
  log.debug(
    { patternCount: patterns.length, eventCount: events.length },
    'Analyzed time-of-day patterns'
  );
  return patterns;
}

function classifyApproachBehavior(
  dateType: SignificantDate['type'],
  elevatedCategories: RecurringDatePattern['elevatedCategories']
): RecurringDatePattern['approachBehavior'] {
  const hasEmotionalSpike = elevatedCategories.some(
    (c) => EMOTIONAL_CATEGORIES.has(c.category) && c.multiplier > 0.3
  );
  if (dateType === 'loss') return hasEmotionalSpike ? 'increased_anxiety' : 'withdrawal';
  if (dateType === 'celebration' || dateType === 'birthday') {
    return hasEmotionalSpike ? 'increased_engagement' : 'neutral';
  }
  return hasEmotionalSpike ? 'increased_anxiety' : 'neutral';
}

/** Analyze recurring date patterns (anniversaries, etc.). */
export function analyzeRecurringDatePatterns(
  events: TriggerFiringEvent[],
  significantDates: SignificantDate[],
  config: TemporalPatternConfig = DEFAULT_TEMPORAL_CONFIG
): RecurringDatePattern[] {
  if (events.length < config.minObservations || significantDates.length === 0) return [];

  const patterns: RecurringDatePattern[] = [];
  for (const sigDate of significantDates) {
    if (!sigDate.isRecurring) continue;

    const nearbyEvents = events.filter((e) => e.dateProximity?.dateId === sigDate.id);
    if (nearbyEvents.length < config.minObservations) continue;

    const approachDays = nearbyEvents
      .map((e) => e.dateProximity?.daysAway ?? 0)
      .filter((d) => d > 0);
    const trailDays = nearbyEvents
      .map((e) => e.dateProximity?.daysAway ?? 0)
      .filter((d) => d < 0)
      .map((d) => Math.abs(d));

    const leadTimeDays =
      approachDays.length > 0 ? Math.max(...approachDays) : config.dateApproachWindowDays;
    const trailTimeDays =
      trailDays.length > 0 ? Math.max(...trailDays) : config.dateTrailWindowDays;

    const categoryCount = countCategories(nearbyEvents);
    const elevatedCategories: RecurringDatePattern['elevatedCategories'] = [];
    for (const [category, count] of categoryCount) {
      const multiplier = count / nearbyEvents.length;
      if (multiplier >= 0.2) {
        elevatedCategories.push({
          category,
          multiplier: Math.round(multiplier * 100) / 100,
          confidence: Math.min(count / 5, 1),
        });
      }
    }

    const approachBehavior = classifyApproachBehavior(sigDate.type, elevatedCategories);
    patterns.push({
      dateId: sigDate.id,
      leadTimeDays,
      trailTimeDays,
      elevatedCategories,
      approachBehavior,
    });

    log.debug(
      {
        dateId: sigDate.id,
        dateType: sigDate.type,
        approachBehavior,
        eventCount: nearbyEvents.length,
      },
      'Analyzed recurring date pattern'
    );
  }

  return patterns;
}

/** Analyze all temporal patterns and update the profile. */
export function analyzeTemporalPatterns(
  profile: UserTriggerProfile,
  config: TemporalPatternConfig = DEFAULT_TEMPORAL_CONFIG
): UserTriggerProfile {
  const intelligence = profile.temporalIntelligence ?? { ...DEFAULT_TEMPORAL_INTELLIGENCE };
  const events = intelligence.recentFirings;

  log.info({ userId: profile.userId, eventCount: events.length }, 'Analyzing temporal patterns');

  const dayPatterns = analyzeDayOfWeekPatterns(events, config);
  const timePatterns = analyzeTimeOfDayPatterns(events, config);
  const datePatterns = analyzeRecurringDatePatterns(events, profile.significantDates, config);

  const hasPatterns = dayPatterns.length > 0 || timePatterns.length > 0 || datePatterns.length > 0;
  const overallConfidence = hasPatterns ? Math.min(events.length / 50, 1) : 0;

  const updatedIntelligence: TemporalIntelligence = {
    ...intelligence,
    dayPatterns,
    timePatterns,
    datePatterns,
    lastAnalyzedAt: new Date(),
    minObservationsForPattern: config.minObservations,
    overallConfidence: Math.round(overallConfidence * 100) / 100,
  };

  log.info(
    {
      userId: profile.userId,
      dayPatternCount: dayPatterns.length,
      timePatternCount: timePatterns.length,
      datePatternCount: datePatterns.length,
      confidence: updatedIntelligence.overallConfidence,
    },
    'Temporal pattern analysis complete'
  );

  return {
    ...profile,
    temporalIntelligence: updatedIntelligence,
    updatedAt: new Date(),
  };
}
