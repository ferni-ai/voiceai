/**
 * Ferni tells its owner that something he did for them finished
 * (services/owner-reports), through outreach's own senders: the guarded
 * texter (verified number, STOP, caps, Focus) and the push service. Quiet
 * hours (their saved window, else the default night) hold both; the report is
 * still kept for the app and the daily note.
 *
 * Behind DONE_REPORTS, read per person (personFlagOn), so a cohort or an
 * override can turn it on for one person first. Off: nothing is stored or sent.
 *
 * @module services/outreach/owner-report-senders
 */

import { personFlagOn } from '../../config/person-flag.js';
import { flagOn, type Env } from '../../config/env-flag.js';
import {
  reportDone,
  type OwnerReport,
  type OwnerReportStore,
  type ReportResult,
  type ReportSenders,
} from '../owner-reports/index.js';
import { createLogger } from '../../utils/safe-logger.js';
import { notePushOutcome } from './delivery/push-outcome.js';
import { bqHash } from '../analytics/bq-events.js';
import { userQuietHours } from './quiet-hours.js';

const log = createLogger({ module: 'owner-report-senders' });

/** No second report text within this long; the push still goes. */
const REPORT_TEXT_GAP_MS = 30 * 60 * 1000;

/** Reports may go by text only where texts to members are on at all (CALL_RESULT_TEXT's rule). */
function reportTextOn(env: Env = process.env): boolean {
  return flagOn('CALL_RESULT_TEXT', env);
}

function defaultReportSenders(env: Env = process.env): ReportSenders {
  return {
    text: async (report, line) => {
      const { sendGuardedText } = await import('./guarded-text.js');
      const sent = await sendGuardedText({
        userId: report.userId,
        body: line,
        kind: 'done-report',
        refId: `${report.source}_${report.sourceId}`,
        minGapMs: REPORT_TEXT_GAP_MS,
      });
      return sent.sent;
    },
    push: async (report, line) => {
      const { isPushNotificationsAvailable, sendPushNotification } =
        await import('./delivery/push-notifications.js');
      if (!isPushNotificationsAvailable()) return false;
      const results = await sendPushNotification({
        userId: report.userId,
        outreachId: `done_${report.source}_${report.sourceId}`,
        personaId: 'ferni',
        title: pushTitle(report),
        body: line,
        data: { type: 'owner_report', source: report.source },
        priority: report.needsYou ? 'high' : 'normal',
      });
      const userTag = bqHash('user', report.userId);
      return notePushOutcome(log, results, { userTag, for: 'owner report' });
    },
    // The shared quiet-hours rule: their saved window, else the default night.
    quiet: async (userId, now) => (await userQuietHours(userId, now)).quiet,
    textOn: () => reportTextOn(env),
  };
}

function pushTitle(report: OwnerReport): string {
  if (report.needsYou) return 'Ferni needs you';
  return report.source === 'note' ? 'What Ferni did today' : 'Ferni finished something';
}

export interface TellDoneDeps {
  store?: OwnerReportStore | null;
  senders?: ReportSenders;
  now?: () => Date;
  env?: Env;
}

/** Tell the owner once; never throws. Callers fire it when their work finishes or fails. */
export async function tellOwnerDone(
  report: OwnerReport,
  deps: TellDoneDeps = {}
): Promise<ReportResult | 'failed'> {
  const env = deps.env ?? process.env;
  const fields = { source: report.source, sourceId: report.sourceId };
  try {
    const enabled = await personFlagOn(report.userId, 'DONE_REPORTS', env);
    if (!enabled) return 'off';
    const store =
      deps.store !== undefined
        ? deps.store
        : (await import('../stores/owner-report-store.js')).firestoreOwnerReportStore();
    if (!store) {
      log.warn(fields, 'Owner report not kept: store unavailable');
      return 'failed';
    }
    const result = await reportDone(report, {
      store,
      senders: deps.senders ?? defaultReportSenders(env),
      now: deps.now ?? (() => new Date()),
      enabled,
      onSendError: (channel, error) =>
        log.warn({ ...fields, channel, error: String(error) }, 'Owner report send threw'),
    });
    log.info({ ...fields, result }, 'Owner report');
    return result;
  } catch (error) {
    log.warn({ ...fields, error: String(error) }, 'Owner report failed');
    return 'failed';
  }
}
