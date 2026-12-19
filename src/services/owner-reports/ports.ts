/**
 * What owner reports need from the outside: a store that claims each report
 * once, and the senders. The Firestore store (L1,
 * services/stores/owner-report-store.ts) and the outreach senders
 * (L4, services/outreach/owner-report-senders.ts) implement them.
 *
 * @module services/owner-reports/ports
 */

import type { OwnerReport, ReportChannel, StoredReport } from './owner-report.js';

export interface OwnerReportStore {
  /**
   * Saves the report under its key unless one is already there (a create
   * that fails when the document exists), so two workers can't both tell.
   * The stored report when this call made it, null when it already existed.
   */
  claim: (report: OwnerReport, key: string, now: Date) => Promise<StoredReport | null>;
  /** Records the channel that took it. */
  markTold: (userId: string, key: string, channel: ReportChannel) => Promise<void>;
  /** One person's reports claimed in [from, to), oldest first, for the daily note and the app. */
  between: (userId: string, from: Date, to: Date) => Promise<StoredReport[]>;
}

export interface ReportSenders {
  /** True when the guarded sender texted it. */
  text: (report: OwnerReport, line: string) => Promise<boolean>;
  /** True when at least one device took the push. */
  push: (report: OwnerReport, line: string) => Promise<boolean>;
  /** Their quiet hours now: nothing is sent, the report waits for the app and the daily note. */
  quiet: (userId: string, now: Date) => Promise<boolean>;
  /** Whether texts may be used for reports at all. */
  textOn: () => boolean;
}
