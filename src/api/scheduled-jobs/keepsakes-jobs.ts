/**
 * Cloud Scheduler job handler for monthly "Who you are becoming" keepsake letters.
 * Fails closed unless KEEPSAKE_ARTIFACTS=on.
 *
 * @module api/scheduled-jobs/keepsakes-jobs
 */
import type { IncomingMessage, ServerResponse } from 'http';
import { flagOn } from '../../config/env-flag.js';
import {
  buildMonthlyBecomingLetter,
  type MonthlyBecomingInput,
} from '../../services/coaching/index.js';
import { firestoreKeepsakesStore } from '../../services/stores/keepsakes-store.js';
import { createLogger } from '../../utils/safe-logger.js';
import { sendJson } from './helpers.js';

const log = createLogger({ module: 'KeepsakesJobs' });

function monthLabelFor(d: Date): string {
  return d.toLocaleString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
}

export async function handleMonthlyBecomingLetterJob(
  req: IncomingMessage,
  res: ServerResponse
): Promise<void> {
  const dryRun = new URL(req.url ?? '/', 'http://localhost').searchParams.get('dryRun') === 'true';
  try {
    const { usersWithFlag } = await import('../../services/platform/cohort-flags.js');
    const eligible = await usersWithFlag('KEEPSAKE_ARTIFACTS');
    if (eligible.length === 0 && !flagOn('KEEPSAKE_ARTIFACTS')) {
      sendJson(res, 200, {
        success: true,
        job: 'monthly-becoming-letter',
        checked: 0,
        skipped: 'flag_off',
      });
      return;
    }
    const store = firestoreKeepsakesStore();
    const monthLabel = monthLabelFor(new Date());
    let generated = 0;
    let skipped = 0;
    for (const userId of eligible) {
      // eslint-disable-next-line no-await-in-loop -- one user at a time, so a monthly batch never floods Firestore
      const cards = store ? await store.listCards(userId, 12) : [];
      const input: MonthlyBecomingInput = {
        userId,
        callerName: 'friend',
        monthLabel,
        completedCommitments: cards.map((c) => c.whatShifted),
        recurringThemes: cards.map((c) => c.whatWeNamed),
        momentsOfCourage: cards.filter((c) => c.oneTinyStep).map((c) => c.oneTinyStep as string),
      };
      const letter = buildMonthlyBecomingLetter(input);
      if (!letter) {
        skipped++;
        continue;
      }
      // eslint-disable-next-line no-await-in-loop -- saved before the next user is read, in the same order
      if (!dryRun && store) await store.saveLetter(letter);
      generated++;
    }
    sendJson(res, 200, {
      success: true,
      job: 'monthly-becoming-letter',
      dryRun,
      checked: eligible.length,
      generated,
      skipped,
    });
  } catch (error) {
    log.error({ error: String(error) }, 'Monthly becoming letter job failed');
    sendJson(res, 500, { success: false, job: 'monthly-becoming-letter', error: String(error) });
  }
}
