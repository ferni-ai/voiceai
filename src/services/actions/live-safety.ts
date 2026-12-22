/**
 * The action gate's safety state, filled from live readers (UNIFIED_ACTION_GATE).
 *
 * A caller may claim a state (who is speaking, a hold it already knows of). This
 * only ever adds to it: each hold a reader finds is set, none is cleared, and the
 * speaker is never taken to be a verified owner unless the caller says so.
 *
 * - Always, for the account: a crisis signal in the last ACTION_CRISIS_LOOKBACK_DAYS
 *   (hadCrisisWithin), the background minor hold (backgroundHeld) and the erasure mark
 *   (isErasedOrErasing on the record erase-user-record.ts marks, USER_RECORDS_COLLECTION).
 *   A missing record counts as erased: every member's record is written at their first
 *   call or app visit (getOrCreateProfile), and the ids never stored (a callee on a call
 *   placed for a member, an anonymous demo visitor) take no action of their own.
 * - On a live call (a session id), as well: that call's crisis read (crisisRiskThisCall)
 *   and MINOR_CARE's hold on it (minorHeld).
 *
 * A reader that throws, or answers anything but false, holds: the action is refused,
 * never sent. That is logged once per reader, with nothing about the user.
 *
 * @module services/actions/live-safety
 */

import { getFirestoreDatabase } from '../../config/environment.js';
import { isErasedOrErasing } from '../../utils/erasing-mark.js';
import { backgroundHeld } from '../../utils/minor-care-background-hold.js';
import { minorHeld } from '../../utils/minor-care.js';
import { createLogger } from '../../utils/safe-logger.js';
import { sharedFirestore } from '../../utils/shared-firestore.js';
import { CRISIS_QUIET_DAYS, hadCrisisWithin } from '../human-transfer/crisis-signals.js';
import { USER_RECORDS_COLLECTION } from '../platform/user-stores.js';
import { crisisRiskThisCall } from '../safety/index.js';
import type { ActionSafetyState } from './action-policy.js';

const log = createLogger({ module: 'live-safety' });

/** How far back a crisis signal holds an action taken with no live call. */
const ACTION_CRISIS_LOOKBACK_DAYS = CRISIS_QUIET_DAYS;

type Answer = boolean | Promise<boolean>;

interface LiveSafetyReaders {
  readonly crisisOnCall: (sessionId: string) => Answer;
  readonly crisisRecently: (userId: string) => Answer;
  readonly minorOnCall: (sessionId: string) => Answer;
  readonly minorInBackground: (userId: string) => Answer;
  readonly erasing: (userId: string) => Answer;
}

const db = (): ReturnType<typeof sharedFirestore> =>
  sharedFirestore({ ignoreUndefinedProperties: true, databaseId: getFirestoreDatabase() });

const readers: LiveSafetyReaders = {
  crisisOnCall: (sessionId) => crisisRiskThisCall(sessionId),
  crisisRecently: async (userId) => hadCrisisWithin(db(), userId, ACTION_CRISIS_LOOKBACK_DAYS),
  minorOnCall: (sessionId) => minorHeld(sessionId),
  minorInBackground: async (userId) => backgroundHeld(userId),
  erasing: async (userId) =>
    isErasedOrErasing(await db().collection(USER_RECORDS_COLLECTION).doc(userId).get()),
};

const warned = new Set<keyof LiveSafetyReaders>();

const UNVERIFIED: ActionSafetyState = { speakerVerified: false, actorKind: 'unverified' };

async function holds(name: keyof LiveSafetyReaders, key: string): Promise<boolean> {
  try {
    return (await readers[name](key)) !== false;
  } catch (error) {
    if (!warned.has(name)) {
      warned.add(name);
      const errorType = error instanceof Error ? error.name : typeof error;
      log.warn({ reader: name, errorType }, 'Action safety reader unreadable: action held');
    }
    return true;
  }
}

/** The caller's claimed state (unverified when none), raised by every hold the readers find. */
export async function liveSafetyState(
  userId: string,
  sessionId: string | undefined,
  claimed: ActionSafetyState = UNVERIFIED
): Promise<ActionSafetyState> {
  const call = sessionId?.trim() || undefined;
  const onCall = async (name: 'crisisOnCall' | 'minorOnCall'): Promise<boolean> =>
    call ? holds(name, call) : false;
  const [crisisNow, crisisLately, minorNow, minorLately, erasing] = await Promise.all([
    onCall('crisisOnCall'),
    holds('crisisRecently', userId),
    onCall('minorOnCall'),
    holds('minorInBackground', userId),
    holds('erasing', userId),
  ]);
  return {
    ...claimed,
    activeCrisis: claimed.activeCrisis === true || crisisNow || crisisLately,
    minorHeld: claimed.minorHeld === true || minorNow || minorLately,
    erasing: claimed.erasing === true || erasing,
  };
}
