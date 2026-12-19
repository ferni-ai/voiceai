/**
 * Timezone-aware local hour, day-of-week, quiet-hour, and time-period utilities.
 */

import type { TimePeriod } from './types.js';

const DAY_MAP: Record<string, number> = {
  Sun: 0,
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
};

function getLocalHour(utcTime: Date, timezone: string): number {
  try {
    const formatter = new Intl.DateTimeFormat('en-US', {
      hour: 'numeric',
      hour12: false,
      timeZone: timezone,
    });
    return Number.parseInt(formatter.format(utcTime), 10);
  } catch {
    return utcTime.getHours();
  }
}

function getLocalDayOfWeek(utcTime: Date, timezone: string): number {
  try {
    const formatter = new Intl.DateTimeFormat('en-US', {
      weekday: 'short',
      timeZone: timezone,
    });
    return DAY_MAP[formatter.format(utcTime)] ?? utcTime.getDay();
  } catch {
    return utcTime.getDay();
  }
}

export function toUserLocalTime(
  utcTime: Date,
  timezone: string
): { hour: number; day: number; date: Date } {
  return {
    hour: getLocalHour(utcTime, timezone),
    day: getLocalDayOfWeek(utcTime, timezone),
    date: utcTime,
  };
}

export function isWithinQuietHours(
  utcTime: Date,
  timezone: string,
  quietHoursStart: string,
  quietHoursEnd: string
): boolean {
  const localHour = getLocalHour(utcTime, timezone);
  const startHour = Number.parseInt(quietHoursStart.split(':')[0] ?? '22', 10);
  const endHour = Number.parseInt(quietHoursEnd.split(':')[0] ?? '7', 10);
  if (startHour > endHour) {
    return localHour >= startHour || localHour < endHour;
  }
  return localHour >= startHour && localHour < endHour;
}

export function isInQuietHours(time: Date, startStr: string, endStr: string): boolean {
  const timeMinutes = time.getHours() * 60 + time.getMinutes();
  const [startHour = 22, startMin = 0] = startStr.split(':').map(Number);
  const [endHour = 7, endMin = 0] = endStr.split(':').map(Number);
  const startMinutes = startHour * 60 + startMin;
  const endMinutes = endHour * 60 + endMin;
  if (startMinutes > endMinutes) {
    return timeMinutes >= startMinutes || timeMinutes < endMinutes;
  }
  return timeMinutes >= startMinutes && timeMinutes < endMinutes;
}

export function isInTimePeriod(time: Date, period: TimePeriod): boolean {
  const hour = time.getHours();
  switch (period) {
    case 'morning':
      return hour >= 6 && hour < 12;
    case 'afternoon':
      return hour >= 12 && hour < 17;
    case 'evening':
      return hour >= 17 && hour < 21;
    case 'night':
      return hour >= 21 || hour < 6;
    case 'anytime':
      return true;
    default:
      return false;
  }
}
