/**
 * The daily care call (DAILY_CARE_CALL): one call a day from Ferni to an older adult who
 * lives alone and asked for it, as in the phone care-call trials. A small pilot: the server
 * flag must be on, the person must hold the DAILY_CARE_CALL cohort flag, and only the first
 * CARE_CALL_CAP of those people (by user id) are ever called. Anyone past the cap is logged
 * and gets nothing, so a mistaken cohort write can't widen the pilot.
 *
 * The call goes through the proactive run like any other (proactive-tick.ts): their opt-ins,
 * verified phone, opt-outs, call hours and daily caps all still apply. It rings from their
 * chosen local hour (outreachPreferences.careCallHour, else CARE_CALL_DEFAULT_HOUR) and waits
 * for call hours rather than turning into a text. After a missed care call the policy calls
 * again the next day, not three days later, and the words go out once as a text
 * (channel-policy.ts careCallRetry, proactive-tick.ts call()).
 *
 * Nothing goes out inside the quiet window after a crisis, and nothing when that read fails
 * (crisisQuietNow, services/safety).
 *
 * @module services/outreach/proactive-channels/care-call-triggers
 */

import { flagOn, type Env } from '../../../config/env-flag.js';
import { createLogger } from '../../../utils/safe-logger.js';
import { usersWithFlag } from '../../platform/cohort-flags.js';
import { crisisQuietNow } from '../../safety/index.js';
import { getFirestoreDb } from '../../../utils/firestore-utils.js';
import { isValidTimezone, localMinutes } from '../call-hours-guard.js';
import type { ProactiveTrigger } from './types.js';

const log = createLogger({ module: 'CareCall' });

const CARE_CALL_FLAG = 'DAILY_CARE_CALL';
/** The pilot's hard limit on people called. */
const CARE_CALL_CAP = 5;
const CARE_CALL_DEFAULT_HOUR = 10;
const EARLIEST_HOUR = 8;
const LATEST_HOUR = 19;
const DAY_MS = 24 * 60 * 60 * 1000;

/** The people in the pilot: cohort holders, first CARE_CALL_CAP by id. Empty while the flag is off. */
async function careCallUserIds(env: Env = process.env): Promise<string[]> {
  if (!flagOn(CARE_CALL_FLAG, env)) return [];
  const holders = [...(await usersWithFlag(CARE_CALL_FLAG, { env }))].sort();
  if (holders.length > CARE_CALL_CAP) {
    log.warn(
      { holders: holders.length, cap: CARE_CALL_CAP },
      'Care call pilot is full; people past the cap get no call'
    );
  }
  return holders.slice(0, CARE_CALL_CAP);
}

/** Their chosen hour, if it is a whole hour inside the day; else the default. */
function careCallHourOf(prefs: unknown): number {
  const hour = (prefs as { careCallHour?: unknown } | undefined)?.careCallHour;
  return typeof hour === 'number' &&
    Number.isInteger(hour) &&
    hour >= EARLIEST_HOUR &&
    hour <= LATEST_HOUR
    ? hour
    : CARE_CALL_DEFAULT_HOUR;
}

/** Today's care call, once their hour has come; one source id per local day. */
function careCallTrigger(
  now: Date,
  localHour: number,
  localDate: string,
  prefs: unknown
): ProactiveTrigger | null {
  if (localHour < careCallHourOf(prefs)) return null;
  const text = 'Hi, it is Ferni. Just calling to hear how your day is going.';
  return {
    sourceId: `care_call:${localDate}`,
    kind: 'care_call',
    weight: 'meaningful',
    timely: true,
    // Waits for call hours instead of becoming a text.
    promisedCall: true,
    text,
    reason: 'the daily call they asked for',
    expiresAt: new Date(now.getTime() + DAY_MS),
  };
}

/**
 * Is the quiet window after a crisis holding them now? A failed read counts as yes. The log
 * names only the outcome: never a crisis word, level, reason or session (OWNER_CALL_HOLD).
 */
async function quietAfterCrisis(userId: string, now: Date): Promise<boolean> {
  let quiet: boolean;
  try {
    quiet = await crisisQuietNow(getFirestoreDb(), userId, now);
  } catch {
    log.warn({ outcome: 'quiet_unreadable' }, 'Care call held');
    return true;
  }
  if (quiet) log.info({ outcome: 'care_call_quiet' }, 'Care call held');
  return quiet;
}

/** Today's care call for this person, or nothing: not in the pilot, before their hour, or quiet. */
export async function careCallTriggers(
  userId: string,
  ctx: { now: Date; timezone?: string; prefs: unknown },
  env: Env = process.env
): Promise<ProactiveTrigger[]> {
  // Unknown time zone: no hour to call at.
  if (!ctx.timezone || !isValidTimezone(ctx.timezone)) return [];
  if (!(await careCallUserIds(env)).includes(userId)) return [];
  const localHour = Math.floor(localMinutes(ctx.now, ctx.timezone) / 60);
  const localDate = new Intl.DateTimeFormat('en-CA', { timeZone: ctx.timezone }).format(ctx.now);
  const trigger = careCallTrigger(ctx.now, localHour, localDate, ctx.prefs);
  if (!trigger) return [];
  if (await quietAfterCrisis(userId, ctx.now)) return [];
  return [trigger];
}
