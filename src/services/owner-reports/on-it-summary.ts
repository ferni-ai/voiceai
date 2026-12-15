/**
 * Partition today's owner reports for the "Ferni's on it" card (PR 4 of
 * docs/plans/2026-12-12-done-reports.md): Done today + Needs you.
 *
 * @module services/owner-reports/on-it-summary
 */

import type { ReportSource, StoredReport } from './owner-report.js';

interface OnItReportItem {
  readonly key: string;
  readonly source: ReportSource;
  readonly headline: string;
  readonly at: string;
  readonly told: StoredReport['told'];
}

interface OnItReportsSummary {
  readonly doneToday: readonly OnItReportItem[];
  readonly needsYou: readonly OnItReportItem[];
}

function toItem(r: StoredReport): OnItReportItem {
  return {
    key: r.key,
    source: r.source,
    headline: r.headline,
    at: r.at,
    told: r.told,
  };
}

/**
 * Split reports claimed within the last 24h (excluding daily rollup notes) into
 * `doneToday` and `needsYou`, newest first.
 */
export function summarizeOwnerReportsForOnIt(
  reports: readonly StoredReport[],
  now: Date = new Date()
): OnItReportsSummary {
  const cutoff = now.getTime() - 24 * 60 * 60_000;
  const recent = reports
    .filter((r) => !r.sourceId.startsWith('daily-note-'))
    .filter((r) => {
      const t = Date.parse(r.at);
      return Number.isFinite(t) && t >= cutoff && t <= now.getTime() + 60_000;
    })
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at));

  const doneToday: OnItReportItem[] = [];
  const needsYou: OnItReportItem[] = [];
  for (const r of recent) {
    if (r.needsYou) needsYou.push(toItem(r));
    else doneToday.push(toItem(r));
  }
  return { doneToday, needsYou };
}
