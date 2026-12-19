/**
 * Pure availability slot, day overview, and week overview analytics.
 *
 * @module calendar/unified-store/availability-analytics
 */

import type { CalendarEvent, DayOverview, TimeSlot, WeekOverview } from '../types.js';

const WORK_DAY_START_HOUR = 9;
const WORK_DAY_END_HOUR = 18;
const BACK_TO_BACK_GAP_MINUTES = 15;
const OVERLOAD_THRESHOLD_MINUTES = 360;

export function computeFreeTimeSlots(
  events: readonly CalendarEvent[],
  date: Date,
  options: { minDurationMinutes?: number; workDayOnly?: boolean } = {}
): TimeSlot[] {
  const { minDurationMinutes = 30, workDayOnly = true } = options;

  const dayStart = new Date(date);
  dayStart.setHours(workDayOnly ? WORK_DAY_START_HOUR : 0, 0, 0, 0);

  const dayEnd = new Date(date);
  dayEnd.setHours(workDayOnly ? WORK_DAY_END_HOUR : 23, 59, 59, 999);

  const slots: TimeSlot[] = [];
  let currentTime = dayStart;

  const sortedEvents = events
    .filter((e) => !e.isAllDay)
    .sort((a, b) => a.startTime.getTime() - b.startTime.getTime());

  for (const event of sortedEvents) {
    if (event.startTime > currentTime) {
      const duration = Math.round((event.startTime.getTime() - currentTime.getTime()) / 60000);
      if (duration >= minDurationMinutes) {
        slots.push({
          start: new Date(currentTime),
          end: new Date(event.startTime),
          durationMinutes: duration,
        });
      }
    }
    if (event.endTime > currentTime) {
      currentTime = new Date(event.endTime);
    }
  }

  if (currentTime < dayEnd) {
    const duration = Math.round((dayEnd.getTime() - currentTime.getTime()) / 60000);
    if (duration >= minDurationMinutes) {
      slots.push({
        start: new Date(currentTime),
        end: new Date(dayEnd),
        durationMinutes: duration,
      });
    }
  }

  return slots;
}

export function computeDayOverview(date: Date, events: CalendarEvent[]): DayOverview {
  const nonAllDay = events.filter((e) => !e.isAllDay);
  const totalMeetingMinutes = nonAllDay.reduce(
    (sum, e) => sum + Math.round((e.endTime.getTime() - e.startTime.getTime()) / 60000),
    0
  );

  let hasBackToBack = false;
  for (let i = 1; i < nonAllDay.length; i += 1) {
    const prev = nonAllDay[i - 1];
    const curr = nonAllDay[i];
    if (prev !== undefined && curr !== undefined) {
      const gap = (curr.startTime.getTime() - prev.endTime.getTime()) / 60000;
      if (gap < BACK_TO_BACK_GAP_MINUTES) {
        hasBackToBack = true;
        break;
      }
    }
  }

  const workDayMinutes = (WORK_DAY_END_HOUR - WORK_DAY_START_HOUR) * 60;
  return {
    date,
    events,
    totalMeetings: nonAllDay.length,
    totalMeetingMinutes,
    freeTimeMinutes: workDayMinutes - totalMeetingMinutes,
    firstEvent: nonAllDay[0],
    lastEvent: nonAllDay[nonAllDay.length - 1],
    isOverloaded: totalMeetingMinutes > OVERLOAD_THRESHOLD_MINUTES,
    hasBackToBack,
  };
}

export function buildWeekDayDates(startOfWeek: Date): Date[] {
  return Array.from({ length: 7 }, (_, i) => {
    const day = new Date(startOfWeek);
    day.setDate(startOfWeek.getDate() + i);
    return day;
  });
}

export function computeWeekOverview(startOfWeek: Date, days: DayOverview[]): WeekOverview {
  let totalMeetings = 0;
  let busiestDay: { day: string; meetings: number } | null = null;
  let lightestDay: { day: string; meetings: number } | null = null;
  const backToBackDays: string[] = [];

  for (const overview of days) {
    totalMeetings += overview.totalMeetings;
    const dayName = overview.date.toLocaleDateString('en-US', { weekday: 'long' });

    if (busiestDay === null || overview.totalMeetings > busiestDay.meetings) {
      busiestDay = { day: dayName, meetings: overview.totalMeetings };
    }
    if (lightestDay === null || overview.totalMeetings < lightestDay.meetings) {
      lightestDay = { day: dayName, meetings: overview.totalMeetings };
    }
    if (overview.hasBackToBack) {
      backToBackDays.push(dayName);
    }
  }

  const endOfWeek = new Date(startOfWeek);
  endOfWeek.setDate(startOfWeek.getDate() + 6);
  endOfWeek.setHours(23, 59, 59, 999);

  return {
    startDate: startOfWeek,
    endDate: endOfWeek,
    days,
    totalMeetings,
    busiestDay,
    lightestDay,
    backToBackDays,
    averageMeetingsPerDay: totalMeetings / 7,
  };
}
