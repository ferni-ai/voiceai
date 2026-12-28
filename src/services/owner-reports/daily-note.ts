/**
 * Daily 7pm Progress Note (PR 3 of docs/plans/2026-12-12-done-reports.md).
 *
 * Sums up what Ferni finished today from stored owner reports and closed
 * follow-ups, plus anything still open or waiting on the owner. Returns null
 * on a quiet day so Ferni never sends empty noise.
 *
 * @module services/owner-reports/daily-note
 */

import { reportLine, type OwnerReport, type StoredReport } from './owner-report.js';
import { reportDone, type ReportDeps, type ReportResult } from './report-done.js';

interface DailyProgressNoteInput {
  readonly userId: string;
  /** UTC YYYY-MM-DD (or owner local date key) used to make the note once-per-day. */
  readonly dateKey: string;
  readonly entries: readonly StoredReport[];
  readonly closedFollowUpLabels?: readonly string[];
  readonly openItemLabels?: readonly string[];
}

interface DailyProgressNote {
  readonly dateKey: string;
  readonly doneCount: number;
  readonly needsYouCount: number;
  readonly openCount: number;
  readonly headline: string;
  readonly report: OwnerReport;
}

const MAX_LISTED = 3;

function joinItems(items: readonly string[]): string {
  const trimmed = items.map((s) => reportLine(s).replace(/[.!?]+$/, '')).filter(Boolean);
  if (trimmed.length === 0) return '';
  if (trimmed.length <= MAX_LISTED) return trimmed.join('; ');
  const rest = trimmed.length - MAX_LISTED;
  return `${trimmed.slice(0, MAX_LISTED).join('; ')}, and ${rest} more`;
}

/**
 * Pure builder for the daily progress note. Returns null when nothing was
 * completed, closed, or flagged as needing the owner today.
 */
function buildDailyProgressNote(input: DailyProgressNoteInput): DailyProgressNote | null {
  const nonDaily = input.entries.filter((r) => !r.sourceId.startsWith('daily-note-'));
  const needsYou = nonDaily.filter((r) => r.needsYou);
  const completed = nonDaily.filter((r) => !r.needsYou);
  const closed = (input.closedFollowUpLabels ?? []).filter((s) => s.trim().length > 0);
  const open = (input.openItemLabels ?? []).filter((s) => s.trim().length > 0);

  const doneCount = completed.length + closed.length;
  const needsYouCount = needsYou.length;

  // Quiet day: nothing done and nothing needing the owner -> skip sending.
  if (doneCount === 0 && needsYouCount === 0) return null;

  const parts: string[] = [];
  if (doneCount > 0) {
    const doneHeadlines = [...completed.map((r) => r.headline), ...closed];
    parts.push(`Done today: ${joinItems(doneHeadlines)}.`);
  }
  if (needsYouCount > 0) {
    parts.push(`Needs you: ${joinItems(needsYou.map((r) => r.headline))}.`);
  }
  if (open.length > 0) {
    parts.push(`Still open: ${open.length} ${open.length === 1 ? 'item' : 'items'}.`);
  }

  const headline = reportLine(parts.join(' '));
  return {
    dateKey: input.dateKey,
    doneCount,
    needsYouCount,
    openCount: open.length,
    headline,
    report: {
      userId: input.userId,
      source: 'reminder',
      sourceId: `daily-note-${input.dateKey}`,
      headline,
      needsYou: needsYouCount > 0,
    },
  };
}

/**
 * Compute and send one person's daily progress note through `reportDone`.
 * Idempotent per (userId, dateKey).
 */
export async function deliverDailyProgressNote(
  input: Omit<DailyProgressNoteInput, 'entries'> & {
    readonly windowStart: Date;
    readonly windowEnd: Date;
  },
  deps: ReportDeps
): Promise<{ status: ReportResult | 'quiet_day'; note: DailyProgressNote | null }> {
  const entries = await deps.store.between(input.userId, input.windowStart, input.windowEnd);
  const note = buildDailyProgressNote({
    userId: input.userId,
    dateKey: input.dateKey,
    entries,
    closedFollowUpLabels: input.closedFollowUpLabels,
    openItemLabels: input.openItemLabels,
  });
  if (!note) return { status: 'quiet_day', note: null };
  const status = await reportDone(note.report, deps);
  return { status, note };
}
