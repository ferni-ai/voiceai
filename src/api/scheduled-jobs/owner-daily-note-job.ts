/**
 * POST /api/jobs/owner-daily-note (hourly): Ferni's 7pm "what I did today"
 * note for people with DONE_REPORTS on (services/outreach/owner-report-daily-note.ts).
 * Finds nobody unless COHORT_FLAGS is on and someone's own flag is.
 *
 * @module api/scheduled-jobs/owner-daily-note-job
 */
import type { ServerResponse } from 'http';
import { logJobRun } from '../../utils/job-run.js';
import { createLogger } from '../../utils/safe-logger.js';
import { sendJson } from './helpers.js';

const log = createLogger({ module: 'owner-daily-note-job' });

export async function handleOwnerDailyNote(res: ServerResponse): Promise<void> {
  try {
    const [{ runDailyNotes }, { firestoreOwnerReportStore }, { usersWithFlag }, hold, users] =
      await Promise.all([
        import('../../services/outreach/owner-report-daily-note.js'),
        import('../../services/stores/owner-report-store.js'),
        import('../../services/platform/cohort-flags.js'),
        import('../../utils/minor-care-background-hold.js'),
        import('../../services/outreach/guarded-text-store.js'),
        // MINOR_CARE: registers the hold reader; without it everyone is held
        import('../../services/outreach/minor-care-background-read.js'),
      ]);
    const [{ timezoneOf }, { tellOwnerDone }] = await Promise.all([
      import('../../services/outreach/proactive-channels/proactive-tick.js'),
      import('../../services/outreach/owner-report-senders.js'),
    ]);
    const store = firestoreOwnerReportStore();
    if (!store) throw new Error('Firestore is not available');
    const result = await runDailyNotes({
      holders: () => usersWithFlag('DONE_REPORTS'),
      held: (userId) => hold.backgroundHeld(userId),
      zoneOf: async (userId) => timezoneOf((await users.firestoreTextStore.userDoc(userId)) ?? {}),
      store,
      tell: (report) => tellOwnerDone(report, { store }),
      now: new Date(),
    });
    logJobRun(log, 'OWNER_DAILY_NOTE', result);
    sendJson(res, 200, { success: true, job: 'owner-daily-note', ...result });
  } catch (error) {
    log.error({ error: String(error) }, 'Owner daily note job failed');
    sendJson(res, 500, { success: false, job: 'owner-daily-note', error: String(error) });
  }
}
