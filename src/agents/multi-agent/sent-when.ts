/**
 * How long ago a text was sent, as Ferni would say it.
 *
 * @module agents/multi-agent/sent-when
 */
import { isValidTimeZone, wallTimeIn } from '../../utils/time-zone.js';

// Both read the shared per-zone formatter (wallTimeIn), never a new one per call.
function localDay(at: Date, timeZone: string): string {
  const { year, month, day } = wallTimeIn(at, timeZone);
  return `${year}-${month}-${day}`;
}

function localHour(at: Date, timeZone: string): number {
  return wallTimeIn(at, timeZone).hour;
}

/** "about 2 hours ago", with "this morning" or "last night" in their zone when it differs from now. */
export function sentWhen(sentAt: Date, now: Date, timeZone?: string): string {
  const minutes = Math.max(0, Math.round((now.getTime() - sentAt.getTime()) / 60_000));
  const hours = Math.round(minutes / 60);
  const ago =
    minutes < 2
      ? 'a minute ago'
      : minutes < 50
        ? `about ${minutes < 10 ? minutes : Math.round(minutes / 5) * 5} minutes ago`
        : hours <= 1
          ? 'about an hour ago'
          : `about ${hours} hours ago`;
  if (!isValidTimeZone(timeZone)) return ago;
  if (localDay(sentAt, timeZone) !== localDay(now, timeZone)) return `${ago}, last night`;
  const partOfDay = (h: number): string => (h < 12 ? 'morning' : h < 17 ? 'afternoon' : 'evening');
  const then = partOfDay(localHour(sentAt, timeZone));
  return then === partOfDay(localHour(now, timeZone)) ? ago : `${ago}, this ${then}`;
}
