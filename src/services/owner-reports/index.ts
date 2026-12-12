/**
 * Owner reports (agency context): Ferni tells its owner, once, when something
 * it did for them finished, and keeps each report for the app and the daily
 * note. Behind DONE_REPORTS (off). Plan: docs/plans/2026-12-12-done-reports.md.
 * Other contexts import from here only.
 *
 * @module services/owner-reports
 */

export {
  REPORT_LINE_MAX,
  REPORT_SOURCES,
  channelOrder,
  reportKey,
  reportLine,
  type OwnerReport,
  type ReportChannel,
  type ReportSource,
  type StoredReport,
} from './owner-report.js';
export type { OwnerReportStore, ReportSenders } from './ports.js';
export { reportDone, type ReportDeps, type ReportResult } from './report-done.js';
