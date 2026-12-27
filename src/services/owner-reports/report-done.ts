/**
 * Tell the owner once that something Ferni did for them finished. The report
 * is claimed first (once per source and id, across processes), then sent on
 * the first channel that takes it. It is kept either way, so the app and the
 * daily note show it even when nothing could be sent.
 *
 * The caller decides whether reports are on for this person (DONE_REPORTS)
 * and passes `enabled`; this context reads no flags.
 *
 * @module services/owner-reports/report-done
 */

import {
  channelOrder,
  reportKey,
  reportLine,
  type OwnerReport,
  type ReportChannel,
} from './owner-report.js';
import type { OwnerReportStore, ReportSenders } from './ports.js';

export type ReportResult = 'off' | 'empty' | 'already' | ReportChannel;

export interface ReportDeps {
  readonly store: OwnerReportStore;
  readonly senders: ReportSenders;
  readonly now: () => Date;
  readonly enabled: boolean;
  /** Told about a send, a quiet-hours read or a bookkeeping write that threw. */
  readonly onSendError?: (channel: ReportChannel, error: unknown) => void;
}

export async function reportDone(report: OwnerReport, deps: ReportDeps): Promise<ReportResult> {
  if (!deps.enabled) return 'off';
  const line = reportLine(report.headline);
  if (!line) return 'empty';
  const key = reportKey(report.source, report.sourceId);
  const now = deps.now();
  const claimed = await deps.store.claim({ ...report, headline: line }, key, now);
  if (!claimed) return 'already';
  // A quiet-hours read that throws counts as quiet: the report waits for the app, never lost.
  const quiet = await deps.senders.quiet(report.userId, now).catch((error: unknown) => {
    deps.onSendError?.('app', error);
    return true;
  });
  if (quiet) return 'app';
  for (const channel of channelOrder(report.needsYou, deps.senders.textOn())) {
    const send = channel === 'text' ? deps.senders.text : deps.senders.push;
    const went = await send(report, line).catch((error: unknown) => {
      deps.onSendError?.(channel, error);
      return false;
    });
    if (went) {
      // It went: a failed bookkeeping write must not turn a sent report into a failure.
      await deps.store.markTold(report.userId, key, channel).catch((error: unknown) => {
        deps.onSendError?.(channel, error);
      });
      return channel;
    }
  }
  return 'app';
}
