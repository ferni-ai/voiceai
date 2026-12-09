/**
 * The day of the week and time slot outreach analytics files an event under (#4716). With
 * OUTREACH_ANALYTICS_PERSON_ZONE on, in the person's own zone (their saved timezone, the one the
 * quiet-hours check reads); off, or with no valid zone, on the server clock, exactly as before.
 *
 * @module services/outreach/outreach-local-time
 */

import { flagOn } from '../../config/env-flag.js';
import { createLogger } from '../../utils/safe-logger.js';
import { isValidTimeZone, wallTimeIn } from '../../utils/time-zone.js';

const log = createLogger({ module: 'OutreachLocalTime' });

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/** Where an outreach event is counted in bestDays and bestTimeSlots. */
export interface OutreachBuckets {
  dayOfWeek: string;
  timeSlot: string;
}

/**
 * The zone to file a person's outreach in: their saved timezone with the flag on, else undefined
 * (the server clock). The saved zone is never read with the flag off; a failed read is undefined.
 */
export async function outreachZone(userId: string | undefined): Promise<string | undefined> {
  if (!flagOn('OUTREACH_ANALYTICS_PERSON_ZONE') || !userId) return undefined;
  try {
    const { userTimezone } = await import('./call-hours-guard.js');
    return await userTimezone(userId);
  } catch {
    log.debug({ userId, reason: 'zone-read-failed' }, 'Outreach analytics on the server clock');
    return undefined;
  }
}

/** The day and slot `at` falls in: in `timeZone` with the flag on, else on the server clock. */
export function outreachBuckets(at: Date, timeZone?: string): OutreachBuckets {
  if (flagOn('OUTREACH_ANALYTICS_PERSON_ZONE') && isValidTimeZone(timeZone)) {
    const { year, month, day, hour } = wallTimeIn(at, timeZone);
    const date = new Date(0);
    date.setUTCFullYear(year, month - 1, day);
    return { dayOfWeek: DAYS[date.getUTCDay()], timeSlot: slotOf(hour) };
  }
  return { dayOfWeek: DAYS[at.getDay()], timeSlot: slotOf(at.getHours()) };
}

/** The analytics time slot of an hour 0-23 (moved from outreach-analytics.ts). */
function slotOf(hour: number): string {
  if (hour >= 5 && hour < 9) return 'early_morning';
  if (hour >= 9 && hour < 12) return 'morning';
  if (hour >= 12 && hour < 14) return 'midday';
  if (hour >= 14 && hour < 17) return 'afternoon';
  if (hour >= 17 && hour < 21) return 'evening';
  return 'night';
}
