/**
 * Cloud Scheduler job handler for the 7pm Done Reports daily progress note.
 * Fails closed unless DONE_REPORTS has eligible users or is on.
 *
 * @module api/scheduled-jobs/daily-progress-note-job
 */
import type { IncomingMessage, ServerResponse } from 'http';
import { flagOn } from '../../config/env-flag.js';
import { deliverDailyProgressNote } from '../../services/owner-reports/index.js';
import { createLogger } from '../../utils/safe-logger.js';
import { sendJson } from './helpers.js';

const log = createLogger({ module: 'DailyProgressNoteJob' });

const MAX_GLOBAL_USERS = 200;

function parsePauseMs(value: unknown): number | null {
  if (!value) return null;
  if (value instanceof Date) return Number.isFinite(value.getTime()) ? value.getTime() : null;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'string') {
    const parsed = Date.parse(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  if (
    typeof value === 'object' &&
    'toDate' in value &&
    typeof (value as { toDate: unknown }).toDate === 'function'
  ) {
    const date = (value as { toDate: () => Date }).toDate();
    return date instanceof Date && Number.isFinite(date.getTime()) ? date.getTime() : null;
  }
  return null;
}

async function listGlobalOptedInUsers(nowMs: number = Date.now()): Promise<string[]> {
  const { getFirestoreDb } = await import('../../utils/firestore-utils.js');
  const db = getFirestoreDb();
  if (!db) return [];
  const snap = await db.collection('bogle_users').limit(MAX_GLOBAL_USERS).get();
  return snap.docs
    .filter((doc) => {
      const data = doc.data() as Record<string, unknown>;
      const prefs = data.outreachPreferences as Record<string, unknown> | undefined;
      if (
        data.erasing === true ||
        data.minorHeld === true ||
        data.outreachOptOut === true ||
        data.activeCrisis === true ||
        data.emotionalState === 'crisis'
      ) {
        return false;
      }
      if (prefs?.enabled === false) return false;
      const freq =
        typeof prefs?.proactiveFrequency === 'string'
          ? prefs.proactiveFrequency.trim().toLowerCase()
          : '';
      if (freq === 'off' || freq === 'none') return false;
      const pauseCandidates = [data.pauseUntil, prefs?.pauseUntil, prefs?.proactiveSnoozeUntil];
      for (const candidate of pauseCandidates) {
        const pauseMs = parsePauseMs(candidate);
        if (pauseMs !== null && pauseMs > nowMs) return false;
      }
      return true;
    })
    .map((doc) => doc.id);
}

export async function handleDailyProgressNoteJob(
  req: IncomingMessage,
  res: ServerResponse
): Promise<void> {
  const dryRun = new URL(req.url ?? '/', 'http://localhost').searchParams.get('dryRun') === 'true';
  try {
    const { usersWithFlag } = await import('../../services/platform/cohort-flags.js');
    const cohortUsers = await usersWithFlag('DONE_REPORTS');
    const globalEnabled = flagOn('DONE_REPORTS');
    if (cohortUsers.length === 0 && !globalEnabled) {
      sendJson(res, 200, {
        success: true,
        job: 'daily-progress-note',
        checked: 0,
        skipped: 'flag_off',
      });
      return;
    }
    const eligible =
      cohortUsers.length === 0 && globalEnabled ? await listGlobalOptedInUsers() : cohortUsers;
    const [{ firestoreOwnerReportStore }, { defaultReportSenders, reportTextOn }] =
      await Promise.all([
        import('../../services/stores/owner-report-store.js'),
        import('../../services/outreach/owner-report-senders.js'),
      ]);
    const store = firestoreOwnerReportStore();
    if (!store) throw new Error('Owner report store unavailable');
    const now = new Date();
    const windowStart = new Date(now.getTime() - 24 * 60 * 60_000);
    const dateKey = now.toISOString().slice(0, 10);
    const senders = defaultReportSenders();
    let sent = 0;
    let quietDays = 0;
    let already = 0;
    for (const userId of eligible) {
      if (dryRun) continue;
      // eslint-disable-next-line no-await-in-loop -- one owner at a time, in order, so a slow send can't pile up the run
      const result = await deliverDailyProgressNote(
        { userId, dateKey, windowStart, windowEnd: now },
        {
          store,
          senders,
          now: () => now,
          enabled: true,
          onSendError: (channel, error) =>
            log.warn({ channel, error: String(error) }, 'Daily progress note send issue'),
        }
      );
      if (result.status === 'quiet_day') quietDays++;
      else if (result.status === 'already') already++;
      else if (result.status === 'push' || result.status === 'text' || result.status === 'app') {
        sent++;
      }
    }
    sendJson(res, 200, {
      success: true,
      job: 'daily-progress-note',
      dryRun,
      textEnabled: reportTextOn(),
      checked: eligible.length,
      sent,
      quietDays,
      already,
    });
  } catch (error) {
    log.error({ error: String(error) }, 'Daily progress note job failed');
    sendJson(res, 500, { success: false, job: 'daily-progress-note', error: String(error) });
  }
}
