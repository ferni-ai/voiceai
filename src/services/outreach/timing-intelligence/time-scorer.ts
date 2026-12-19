/**
 * Outreach candidate time generation, blocking checks, receptivity scoring, and decision builder.
 */

import type { OutreachPriority } from '../decision-engine.js';
import {
  isInQuietHours,
  isInTimePeriod,
  isWithinQuietHours,
  toUserLocalTime,
} from './timezone-utils.js';
import type { TimingContext, TimingDecision, TimingProfile } from './types.js';

const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

function scoreSleepBonus(hour: number, profile: TimingProfile): number {
  const { sleepPattern } = profile.lifeContext;
  if (sleepPattern === undefined) return 0;
  let bonus = 0;
  if (sleepPattern.isEarlyBird && hour >= 6 && hour <= 9) bonus += 0.05;
  if (sleepPattern.isNightOwl && hour >= 20 && hour <= 23) bonus += 0.05;
  return bonus;
}

function scoreWorkBonus(hour: number, day: number, profile: TimingProfile): number {
  const { workSchedule } = profile.lifeContext;
  if (workSchedule === undefined || !workSchedule.workDays.includes(day)) return 0;
  if (workSchedule.workStart === undefined || workSchedule.workEnd === undefined) return 0;
  const workEndHour = Number.parseInt(workSchedule.workEnd.split(':')[0] ?? '17', 10);
  let bonus = 0;
  if (hour >= 11 && hour <= 13) bonus += 0.05;
  if (hour === workEndHour || hour === workEndHour + 1) bonus += 0.05;
  return bonus;
}

function scoreLifeContextBonus(time: Date, profile: TimingProfile): number {
  const hour = time.getHours();
  return scoreSleepBonus(hour, profile) + scoreWorkBonus(hour, time.getDay(), profile);
}

function scoreTime(time: Date, profile: TimingProfile, context: TimingContext): number {
  let score = 0.5;
  const hour = time.getHours();
  const day = time.getDay();

  if (profile.engagementPatterns.preferredHours.includes(hour)) score += 0.2;
  if (profile.engagementPatterns.preferredDays.includes(day)) score += 0.1;

  const hourRate = profile.engagementPatterns.responseRateByHour.get(hour);
  if (hourRate !== undefined) score += hourRate * 0.15;

  const dayRate = profile.engagementPatterns.responseRateByDay.get(day);
  if (dayRate !== undefined) score += dayRate * 0.1;

  const channelData = profile.channelTiming[context.channel];
  if (channelData.bestHours.includes(hour)) score += 0.1;

  const preferredPeriod = profile.preferences.bestTimeFor[context.channel];
  if (preferredPeriod !== undefined && isInTimePeriod(time, preferredPeriod)) score += 0.1;

  score += scoreLifeContextBonus(time, profile);
  return Math.min(1, Math.max(0, score));
}

function isBlockedByRulesOrEvents(timeStr: string, day: number, profile: TimingProfile): boolean {
  for (const rule of profile.preferences.neverDuring) {
    if (rule.days !== undefined && !rule.days.includes(day)) continue;
    if (
      rule.startTime !== undefined &&
      rule.endTime !== undefined &&
      timeStr >= rule.startTime &&
      timeStr <= rule.endTime
    ) {
      return true;
    }
  }
  for (const event of profile.lifeContext.recurringEvents) {
    if (
      event.dayOfWeek === day &&
      event.noOutreach &&
      timeStr >= event.startTime &&
      timeStr <= event.endTime
    ) {
      return true;
    }
  }
  return false;
}

function isTimeBlocked(time: Date, profile: TimingProfile, context: TimingContext): boolean {
  const hour = time.getHours();
  const day = time.getDay();
  const timeStr = `${hour.toString().padStart(2, '0')}:${time.getMinutes().toString().padStart(2, '0')}`;

  if (
    context.trigger.priority !== 'urgent' &&
    isInQuietHours(time, profile.preferences.quietHoursStart, profile.preferences.quietHoursEnd)
  ) {
    return true;
  }

  if (isBlockedByRulesOrEvents(timeStr, day, profile)) return true;

  if (context.trigger.priority !== 'urgent') {
    for (const period of profile.lifeContext.busyPeriods) {
      if (
        time >= period.startDate &&
        time <= period.endDate &&
        (!period.urgentOnly || context.trigger.priority !== 'high')
      ) {
        return true;
      }
    }
  }
  return false;
}

function getPriorityWindow(priority: OutreachPriority): number {
  switch (priority) {
    case 'urgent':
      return 1 * 60 * 60 * 1000;
    case 'high':
      return 4 * 60 * 60 * 1000;
    case 'low':
      return 72 * 60 * 60 * 1000;
    case 'medium':
    default:
      return 24 * 60 * 60 * 1000;
  }
}

function generateCandidateTimes(from: Date, windowMs: number): Date[] {
  const candidates: Date[] = [];
  const end = new Date(from.getTime() + windowMs);
  const current = new Date(from);
  current.setMinutes(0, 0, 0);
  current.setHours(current.getHours() + 1);

  while (current <= end) {
    const hour = current.getHours();
    if (hour >= 7 && hour <= 21) candidates.push(new Date(current));
    current.setHours(current.getHours() + 1);
  }
  return candidates;
}

function getFirstAvailableTime(from: Date, profile: TimingProfile): Date {
  const result = new Date(from);
  const quietEnd = Number.parseInt(profile.preferences.quietHoursEnd.split(':')[0] ?? '7', 10);
  const quietStart = Number.parseInt(profile.preferences.quietHoursStart.split(':')[0] ?? '22', 10);
  if (result.getHours() < quietEnd) {
    result.setHours(quietEnd, 0, 0, 0);
  } else if (result.getHours() >= quietStart) {
    result.setDate(result.getDate() + 1);
    result.setHours(quietEnd, 0, 0, 0);
  }
  return result;
}

function generateReasoning(time: Date, score: number, profile: TimingProfile): string {
  const hour = time.getHours();
  const day = time.getDay();
  const reasons: string[] = [];

  if (profile.engagementPatterns.preferredHours.includes(hour)) {
    reasons.push(`${hour}:00 is a preferred hour`);
  }
  if (profile.engagementPatterns.preferredDays.includes(day)) {
    reasons.push(`${DAY_NAMES[day] ?? 'Today'} is a good day`);
  }
  const hourRate = profile.engagementPatterns.responseRateByHour.get(hour);
  if (hourRate !== undefined && hourRate > 0.6) {
    reasons.push('high response rate at this hour');
  }
  if (reasons.length === 0) reasons.push('best available time within window');

  return `${reasons.join(', ')} (confidence: ${(score * 100).toFixed(0)}%)`;
}

export function computeOptimalTime(profile: TimingProfile, context: TimingContext): TimingDecision {
  const now = new Date();
  const userTimezone =
    profile.preferences.timezone !== '' ? profile.preferences.timezone : 'America/New_York';
  const userLocalTime = toUserLocalTime(now, userTimezone);

  if (
    isWithinQuietHours(
      now,
      userTimezone,
      profile.preferences.quietHoursStart,
      profile.preferences.quietHoursEnd
    )
  ) {
    return {
      shouldSendNow: false,
      optimalTime: getFirstAvailableTime(now, profile),
      confidence: 0.5,
      reasoning: `User is in quiet hours (${profile.preferences.quietHoursStart}-${profile.preferences.quietHoursEnd} ${userTimezone})`,
      alternativeTimes: [],
    };
  }

  const nowScore = scoreTime(now, profile, context);
  const nowBlocked = isTimeBlocked(now, profile, context);
  if (!nowBlocked && nowScore > 0.7 && context.trigger.priority !== 'low') {
    return {
      shouldSendNow: true,
      optimalTime: now,
      confidence: nowScore,
      reasoning: `Current time (${userLocalTime.hour}:00 local) scores well based on patterns`,
      alternativeTimes: [],
    };
  }

  const candidates = generateCandidateTimes(now, getPriorityWindow(context.trigger.priority));
  const scored = candidates
    .filter((time) => !isTimeBlocked(time, profile, context))
    .map((time) => ({ time, score: scoreTime(time, profile, context) }))
    .sort((a, b) => b.score - a.score);

  const best = scored[0];
  if (best === undefined) {
    return {
      shouldSendNow: false,
      optimalTime: getFirstAvailableTime(now, profile),
      confidence: 0.3,
      reasoning: 'No optimal times found, using first available',
      alternativeTimes: [],
    };
  }

  const isNow = Math.abs(best.time.getTime() - now.getTime()) < 5 * 60 * 1000;
  return {
    shouldSendNow: isNow && best.score > 0.5,
    optimalTime: best.time,
    confidence: best.score,
    reasoning: generateReasoning(best.time, best.score, profile),
    alternativeTimes: scored.slice(1, 4).map((s) => s.time),
  };
}

export function evaluateTimeForOutreach(
  profile: TimingProfile,
  time: Date,
  context: TimingContext
): { isGood: boolean; score: number; reason: string } {
  if (isTimeBlocked(time, profile, context)) {
    return { isGood: false, score: 0, reason: 'Time is blocked by user preferences' };
  }
  const score = scoreTime(time, profile, context);
  const isGood = score > 0.5;
  return {
    isGood,
    score,
    reason: isGood
      ? `Good time based on patterns (score: ${(score * 100).toFixed(0)}%)`
      : `Below threshold (score: ${(score * 100).toFixed(0)}%)`,
  };
}
