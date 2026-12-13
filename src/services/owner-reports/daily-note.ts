/**
 * The daily note: at 7pm in the owner's zone, one push that says what Ferni
 * finished for them today, from the day's owner reports. Nothing finished,
 * no note. Pure rules only; the job that finds people and sends is
 * services/outreach/owner-report-daily-note.ts.
 *
 * @module services/owner-reports/daily-note
 */

import { wallTimeIn, zonedWallTimeToUtc } from '../../utils/time-zone.js';
import type { OwnerReport, StoredReport } from './owner-report.js';

/** Local hour the note goes out. The hourly job sends it in this hour only. */
const NOTE_HOUR = 19;
/** Headlines named in the note; the rest are counted. */
const NOTE_ITEMS = 3;

export interface NoteDay {
  /** Their local date, YYYY-MM-DD: the note's id, so a day gets one note. */
  readonly date: string;
  /** UTC instant of their local midnight today. */
  readonly start: Date;
}

/** Today in `zone` when `now` is in the note hour there, else null. */
export function noteDayAt(now: Date, zone: string): NoteDay | null {
  const local = wallTimeIn(now, zone);
  if (local.hour !== NOTE_HOUR) return null;
  const pad = (n: number) => String(n).padStart(2, '0');
  return {
    date: `${local.year}-${pad(local.month)}-${pad(local.day)}`,
    start: zonedWallTimeToUtc({ ...local, hour: 0, minute: 0 }, zone),
  };
}

/** The note's words, or null on a day with nothing finished. What needs them comes first. */
export function dailyNoteText(reports: readonly StoredReport[]): string | null {
  const items = reports.filter((r) => r.source !== 'note');
  if (items.length === 0) return null;
  const ordered = [...items.filter((r) => r.needsYou), ...items.filter((r) => !r.needsYou)];
  const named = ordered.slice(0, NOTE_ITEMS).map((r) => r.headline.trim());
  const more = ordered.length - named.length;
  const tail = more > 0 ? [`And ${more} more in the app.`] : [];
  return ["Here's what I did today.", ...named, ...tail].join(' ');
}

/** The note as a report: one per local day, never marked as needing them. */
export function dailyNoteReport(userId: string, day: NoteDay, text: string): OwnerReport {
  return { userId, source: 'note', sourceId: day.date, headline: text, needsYou: false };
}
