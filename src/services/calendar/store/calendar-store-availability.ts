/**
 * Calendar Store Availability & Overview Calculations
 *
 * Pure date-range, free-slot, day-overview, and week-overview calculators
 * decoupled from Firestore persistence.
 *
 * @module services/calendar/store/calendar-store-availability
 */

import type { CalendarEvent, DayOverview, TimeSlot, WeekOverview } from '../types.js';

const WORK_DAY_START_HOUR = 9;
const WORK_DAY_END_HOUR = 18;
const BACK_TO_BACK_GAP_MINUTES = 15;
const OVERLOAD_THRESHOLD_MINUTES = 360;

export function getDayRange(date: Date): { start: Date; end: Date } {
  const start = new Date(date);
  start.setHours(0, 0, 0, 0);
  const end = new Date(date);
  end.setHours(23, 59, 59, 999);
  return { start, end };
}

export function getWeekRange(referenceDate: Date): { start: Date; end: Date } {
  const start = new Date(referenceDate);
  start.setDate(referenceDate.getDate() - referenceDate.getDay());
  start.setHours(0, 0, 0, 0);

  const end = new Date(start);
  end.setDate(start.getDate() + 6);
  end.setHours(23, 59, 59, 999);
  return { start, end };
}

export function computeFreeTimeSlots(
  events: CalendarEvent[],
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
  for (let i = 1; i < nonAllDay.length; i++) {
    const gap = (nonAllDay[i].startTime.getTime() - nonAllDay[i - 1].endTime.getTime()) / 60000;
    if (gap < BACK_TO_BACK_GAP_MINUTES) {
      hasBackToBack = true;
      break;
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

export async function computeWeekOverview(
  referenceDate: Date,
  loadDayOverview: (day: Date) => Promise<DayOverview>
): Promise<WeekOverview> {
  const { start: startOfWeek, end: endOfWeek } = getWeekRange(referenceDate);
  const days: DayOverview[] = [];
  let totalMeetings = 0;
  let busiestDay: { day: string; meetings: number } | null = null;
  let lightestDay: { day: string; meetings: number } | null = null;
  const backToBackDays: string[] = [];

  for (let i = 0; i < 7; i++) {
    const day = new Date(startOfWeek);
    day.setDate(startOfWeek.getDate() + i);

    const overview = await loadDayOverview(day);
    days.push(overview);
    totalMeetings += overview.totalMeetings;

    const dayName = day.toLocaleDateString('en-US', { weekday: 'long' });
    if (!busiestDay || overview.totalMeetings > busiestDay.meetings) {
      busiestDay = { day: dayName, meetings: overview.totalMeetings };
    }
    if (!lightestDay || overview.totalMeetings < lightestDay.meetings) {
      lightestDay = { day: dayName, meetings: overview.totalMeetings };
    }
    if (overview.hasBackToBack) {
      backToBackDays.push(dayName);
    }
  }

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
