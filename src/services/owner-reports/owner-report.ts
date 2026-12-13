/**
 * An owner report: one line Ferni sends its owner when something it did for
 * them finished or failed (a workflow ran, a routine fired, a goal reached a
 * milestone). Pure rules only: the key that makes a report once-only, the
 * channels to try in order, and the line itself.
 *
 * A report carries Ferni's own words, built by the caller from fixed copy and
 * the owner's own labels. Never another person's words, numbers or emails.
 *
 * @module services/owner-reports/owner-report
 */

import { createHash } from 'node:crypto';

/** 'note' is the daily note itself, kept so it is sent once a day; never listed in a note. */
export const REPORT_SOURCES = [
  'workflow',
  'routine',
  'goal',
  'errand',
  'reminder',
  'note',
] as const;
export type ReportSource = (typeof REPORT_SOURCES)[number];

/** Where a report reached the owner. 'app' means it is kept for the app and the daily note only. */
export type ReportChannel = 'text' | 'push' | 'app';

export interface OwnerReport {
  readonly userId: string;
  readonly source: ReportSource;
  /** The finished thing's own id (a workflow run, a routine, a goal milestone). */
  readonly sourceId: string;
  /** What happened, in Ferni's voice: "Your Sunday plan ran: 3 reminders set." */
  readonly headline: string;
  /** True when the owner has to do something (a failure, a choice): it may go by text. */
  readonly needsYou: boolean;
}

export interface StoredReport extends OwnerReport {
  readonly key: string;
  /** UTC ISO time the report was first claimed. */
  readonly at: string;
  /** How it reached them; null until a channel took it. */
  readonly told: ReportChannel | null;
}

/** Longest line sent; a lock screen shows less, and a text costs more past 160 characters. */
const REPORT_LINE_MAX = 300;

/**
 * One report per finished thing: the same source and id always give the same key.
 * An id that had to be cleaned or cut gets a short hash of the raw id, so two
 * different ids ("a/b" and "a.b") never share a key.
 */
export function reportKey(source: ReportSource, sourceId: string): string {
  const id = sourceId.replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 160);
  if (id === sourceId) return `${source}_${id}`;
  const tag = createHash('sha256').update(sourceId).digest('hex').slice(0, 12);
  return `${source}_${id}_${tag}`;
}

/** A text only when it needs them and texts are on; otherwise a push. 'app' is always the floor. */
export function channelOrder(needsYou: boolean, textOn: boolean): readonly ReportChannel[] {
  return needsYou && textOn ? ['text', 'push'] : ['push'];
}

/**
 * The line as sent: one line, no em dashes or ellipses (voice text rules), cut
 * at a word boundary when too long. Empty when the headline is empty.
 */
export function reportLine(headline: string): string {
  const flat = headline
    .replace(/\s*[—–]\s*/g, ', ')
    .replace(/…|\.{3,}/g, '.')
    .replace(/\s+/g, ' ')
    .trim();
  if (flat.length <= REPORT_LINE_MAX) return flat;
  const cut = flat.slice(0, REPORT_LINE_MAX - 1);
  const space = cut.lastIndexOf(' ');
  return `${(space > 0 ? cut.slice(0, space) : cut).replace(/[,;:]$/, '')}.`;
}
