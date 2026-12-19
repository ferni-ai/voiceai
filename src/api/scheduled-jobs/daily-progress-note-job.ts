/**
 * Cloud Scheduler job handler for the 7pm Done Reports daily progress note.
 * Fails closed unless DONE_REPORTS has eligible users or is on.
 *
 * @module api/scheduled-jobs/daily-progress-note-job
 */
import type { IncomingMessage, ServerResponse } from 'http';
import { flagOn } from '../../config/env-flag.js';
import { forgottenTopicsOrNull, isForgotten } from '../../memory/index.js';
import { deliverDailyProgressNote } from '../../services/owner-reports/index.js';
import { getFirestoreDb } from '../../utils/firestore-utils.js';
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

function localHourFor(timeZone: string | undefined, now: Date): number | null {
  if (!timeZone) return null;
  try {
    const hourStr = new Intl.DateTimeFormat('en-US', {
      hour: 'numeric',
      hour12: false,
      timeZone,
    }).format(now);
    const parsed = Number(hourStr);
    return Number.isFinite(parsed) ? parsed % 24 : null;
  } catch {
    return null;
  }
}

async function loadFollowUpContext(
  userId: string,
  windowStart: Date
): Promise<{
  timeZone?: string;
  closedFollowUpLabels: string[];
  openItemLabels: string[];
}> {
  const db = getFirestoreDb();
  if (!db) return { closedFollowUpLabels: [], openItemLabels: [] };
  try {
    const col = db.collection('bogle_users');
    if (typeof col?.doc !== 'function') return { closedFollowUpLabels: [], openItemLabels: [] };
    const userRoot = col.doc(userId);
    const [userDoc, commitSnap, waitSnap, forgotten] = await Promise.all([
      userRoot.get().catch(() => null),
      userRoot
        .collection('commitments')
        .limit(20)
        .get()
        .catch(() => null),
      userRoot
        .collection('waiting_on')
        .where('status', '==', 'awaiting')
        .limit(10)
        .get()
        .catch(() => null),
      forgottenTopicsOrNull(userId).catch(() => null),
    ]);
    const timeZone =
      typeof userDoc?.data()?.timezone === 'string'
        ? (userDoc.data()?.timezone as string)
        : typeof userDoc?.data()?.timeZone === 'string'
          ? (userDoc.data()?.timeZone as string)
          : undefined;
    const closedFollowUpLabels: string[] = [];
    const openItemLabels: string[] = [];
    const startIso = windowStart.toISOString();
    const isSuppressed = (text: string): boolean =>
      forgotten === null ? true : isForgotten(text, forgotten);
    if (commitSnap) {
      for (const d of commitSnap.docs) {
        const data = d.data();
        if (data.forgottenAt) continue;
        const label = String(data.description ?? data.title ?? '').trim();
        if (!label || isSuppressed(label)) continue;
        if (
          data.status === 'completed' &&
          String(data.completedAt ?? data.updatedAt ?? '') >= startIso
        ) {
          closedFollowUpLabels.push(label);
        } else if (data.status === 'active') {
          openItemLabels.push(label);
        }
      }
    }
    if (waitSnap) {
      for (const d of waitSnap.docs) {
        const data = d.data();
        if (data.forgottenAt) continue;
        const subj = String(data.subject ?? '').trim();
        const label = subj
          ? `Waiting on ${String(data.sentToName ?? data.sentTo ?? 'reply')}: ${subj}`
          : '';
        if (label && !isSuppressed(label)) openItemLabels.push(label);
      }
    }
    return {
      timeZone,
      closedFollowUpLabels: closedFollowUpLabels.slice(0, 6),
      openItemLabels: openItemLabels.slice(0, 6),
    };
  } catch {
    return { closedFollowUpLabels: [], openItemLabels: [] };
  }
}

export async function handleDailyProgressNoteJob(
  req: IncomingMessage,
  res: ServerResponse
): Promise<void> {
  const url = new URL(req.url ?? '/', 'http://localhost');
  const dryRun = url.searchParams.get('dryRun') === 'true';
  const force = url.searchParams.get('force') === 'true';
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
    let outsideWindow = 0;
    for (const userId of eligible) {
      if (dryRun) continue;
      // eslint-disable-next-line no-await-in-loop -- one owner at a time, in order, so a slow send can't pile up the run
      const ctx = await loadFollowUpContext(userId, windowStart);
      const localHour = localHourFor(ctx.timeZone, now);
      if (!force && localHour !== null && localHour !== 19) {
        outsideWindow++;
        continue;
      }
      // eslint-disable-next-line no-await-in-loop
      const result = await deliverDailyProgressNote(
        {
          userId,
          dateKey,
          windowStart,
          windowEnd: now,
          closedFollowUpLabels: ctx.closedFollowUpLabels,
          openItemLabels: ctx.openItemLabels,
        },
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
      outsideWindow,
    });
  } catch (error) {
    log.error({ error: String(error) }, 'Daily progress note job failed');
    sendJson(res, 500, { success: false, job: 'daily-progress-note', error: String(error) });
  }
}
