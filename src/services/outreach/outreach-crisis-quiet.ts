/**
 * CRISIS_QUIET_HOLDS_OUTREACH (#6544, off by default): an outreach trigger waits out the quiet
 * time after a crisis. The safety owner reads the window (crisisQuietNow); this module applies it
 * to the shared trigger publisher (trigger-publisher.ts) and to the in-app decision engine
 * (decision-engine.ts processTrigger, the 3-day re-engagement trigger among its triggers), so
 * habit, commitment, pattern, trust, session and re-engagement outreach all hold, not only the
 * senders that read it themselves. A record that can't be
 * read holds the trigger, as owner calls do (owner-call-quiet.ts). No crisis reply is published
 * as a trigger, so this never holds one back.
 *
 * @module services/outreach/outreach-crisis-quiet
 */
import { flagOn, type Env } from '../../config/env-flag.js';
import { errorFields } from '../../utils/error-class.js';
import { getFirestoreDb } from '../../utils/firestore-utils.js';
import { createLogger } from '../../utils/safe-logger.js';
import { crisisQuietNow } from '../safety/index.js';

const log = createLogger({ module: 'outreach-crisis-quiet' });

type QuietRead = (userId: string) => Promise<boolean>;

const readQuiet: QuietRead = async (userId) => crisisQuietNow(getFirestoreDb(), userId);

/** True when this account's outreach trigger must wait: in the quiet time, or unreadable. */
export async function outreachCrisisQuiet(
  userId: string,
  env: Env = process.env,
  quietNow: QuietRead = readQuiet
): Promise<boolean> {
  if (!flagOn('CRISIS_QUIET_HOLDS_OUTREACH', env)) return false;
  try {
    if (!(await quietNow(userId))) return false;
    log.info({ outcome: 'outreach_quiet' }, 'Outreach trigger held: quiet window');
    return true;
  } catch (error) {
    log.warn(
      { outcome: 'outreach_quiet_unreadable', ...errorFields(error) },
      'Outreach trigger held: window unreadable'
    );
    return true;
  }
}
