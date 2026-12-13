/**
 * The daily note job (DONE_REPORTS): run hourly; for each person whose own
 * DONE_REPORTS is on and whose local time is 7pm, build "Here's what I did
 * today" from today's owner reports and tell them once through tellOwnerDone
 * (claimed per local date, so retries and overlapping runs send one note).
 * No stored zone, no note: a UTC guess would push at night. A day with
 * nothing finished sends nothing. MINOR_CARE holds are asked first and fail
 * closed. Logs carry counts only, never a uid or a headline.
 *
 * @module services/outreach/owner-report-daily-note
 */

import {
  dailyNoteReport,
  dailyNoteText,
  noteDayAt,
  type OwnerReport,
  type OwnerReportStore,
} from '../owner-reports/index.js';
import { countReason } from '../../utils/job-run.js';
import { createLogger } from '../../utils/safe-logger.js';

const log = createLogger({ module: 'owner-report-daily-note' });

const MAX_PEOPLE_PER_RUN = 500;
/** Reasons a person had no note written; any other outcome is what tellOwnerDone answered. */
const NO_NOTE = new Set(['minor-care', 'no-timezone', 'not-7pm', 'nothing-today', 'error']);

export interface DailyNoteDeps {
  /** Everyone whose own DONE_REPORTS is on. */
  holders: () => Promise<string[]>;
  /** MINOR_CARE: true holds them (and any failure to read holds them). */
  held: (userId: string) => Promise<boolean>;
  /** Their stored zone, or undefined. */
  zoneOf: (userId: string) => Promise<string | undefined>;
  store: OwnerReportStore;
  tell: (report: OwnerReport) => Promise<string>;
  now: Date;
}

export interface DailyNoteRun {
  considered: number;
  /** People a note was written for. */
  eligible: number;
  sent: number;
  skippedBy: Record<string, number>;
}

async function notePerson(deps: DailyNoteDeps, userId: string): Promise<string> {
  if (await deps.held(userId)) return 'minor-care';
  const zone = await deps.zoneOf(userId);
  if (!zone) return 'no-timezone';
  const day = noteDayAt(deps.now, zone);
  if (!day) return 'not-7pm';
  const text = dailyNoteText(await deps.store.between(userId, day.start, deps.now));
  if (!text) return 'nothing-today';
  return deps.tell(dailyNoteReport(userId, day, text));
}

export async function runDailyNotes(deps: DailyNoteDeps): Promise<DailyNoteRun> {
  const people = [...new Set(await deps.holders())];
  const run: DailyNoteRun = { considered: people.length, eligible: 0, sent: 0, skippedBy: {} };
  for (const [i, userId] of people.entries()) {
    if (i >= MAX_PEOPLE_PER_RUN) {
      countReason(run.skippedBy, 'deferred');
      continue;
    }
    let outcome: string;
    try {
      // eslint-disable-next-line no-await-in-loop -- one person at a time bounds Firestore and push load
      outcome = await notePerson(deps, userId);
    } catch (error) {
      log.warn({ error: String(error) }, 'Daily note failed for one person');
      outcome = 'error';
    }
    if (!NO_NOTE.has(outcome)) run.eligible++;
    if (outcome === 'push' || outcome === 'text') run.sent++;
    else countReason(run.skippedBy, outcome);
  }
  return run;
}
