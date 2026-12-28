/**
 * The action gate's safety state, filled from live readers (UNIFIED_ACTION_GATE).
 *
 * A caller may claim a state (who is speaking, a hold it already knows of). This
 * only ever adds to it: each hold a reader finds is set, none is cleared, and the
 * speaker is never taken to be a verified owner unless the caller says so.
 *
 * - Always, for the account: a crisis signal in the last ACTION_CRISIS_LOOKBACK_DAYS
 *   (readRecentCrisis, holdsContent), the background minor hold (backgroundHeld) and the erasure mark
 *   (isErasedOrErasing on the record erase-user-record.ts marks, USER_RECORDS_COLLECTION).
 *   A missing record, like one that can't be read, counts as erasing: the action is held.
 * - On a live call (a session id), as well: that call's crisis read (crisisRiskThisCall)
 *   and MINOR_CARE's hold on it (minorHeld). Given several ids, each call's holds count.
 *
 * A reader that throws, or answers anything but false, holds: the action is refused,
 * never sent. That is logged once per reader, with nothing about the user.
 *
 * ownNumberCall is never taken from the caller: it is set here, and only for a callUser
 * dial whose number the dial gateway's own check (isOwnVerifiedPhone: both sides in E.164,
 * either missing is no) finds is the member's verified phone. Session ids never grant it.
 * The policy lets that one call ring through a crisis or minor hold (action-policy.ts).
 *
 * @module services/actions/live-safety
 */

import { getFirestoreDatabase } from '../../config/environment.js';
import { isErasedOrErasing } from '../../utils/erasing-mark.js';
import { backgroundHeld } from '../../utils/minor-care-background-hold.js';
import { minorHeld } from '../../utils/minor-care.js';
import { createLogger } from '../../utils/safe-logger.js';
import { sharedFirestore } from '../../utils/shared-firestore.js';
import { CRISIS_QUIET_DAYS } from '../human-transfer/crisis-signals.js';
import { USER_RECORDS_COLLECTION } from '../platform/user-stores.js';
import { crisisRiskThisCall, holdsContentBack, readRecentCrisis } from '../safety/index.js';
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

/** The call or calls an action runs on; blank ids are no call. */
export type SessionIds = string | undefined | ReadonlyArray<string | undefined>;

/** Whether a number is the member's own verified phone: the dial gateway's check (user-reach.ts). */
export type OwnNumberCheck = (userId: string, dialled: string) => Promise<boolean>;

/** The action being gated: what it is, and for a call the number it dials and the gateway's check. */
interface GatedAction {
  readonly toolId: string;
  readonly destination?: string;
  readonly ownNumber?: OwnNumberCheck;
}

const db = (): ReturnType<typeof sharedFirestore> =>
  sharedFirestore({ ignoreUndefinedProperties: true, databaseId: getFirestoreDatabase() });

interface UserRecord {
  readonly exists: boolean;
  data: () => unknown;
}

const userRecord = async (userId: string): Promise<UserRecord> =>
  db().collection(USER_RECORDS_COLLECTION).doc(userId).get();

const readers: LiveSafetyReaders = {
  crisisOnCall: (sessionId) => crisisRiskThisCall(sessionId),
  crisisRecently: async (userId) =>
    holdsContentBack(
      await readRecentCrisis(db(), userId, {
        mode: 'holdsContent',
        days: ACTION_CRISIS_LOOKBACK_DAYS,
      })
    ),
  minorOnCall: (sessionId) => minorHeld(sessionId),
  minorInBackground: async (userId) => backgroundHeld(userId),
  erasing: async (userId) => {
    const record = await userRecord(userId);
    return !record.exists || isErasedOrErasing(record);
  },
};

const warned = new Set<string>();

const UNVERIFIED: ActionSafetyState = { speakerVerified: false, actorKind: 'unverified' };

function warnOnce(reader: string, error: unknown): void {
  if (warned.has(reader)) return;
  warned.add(reader);
  const errorType = error instanceof Error ? error.name : typeof error;
  log.warn({ reader, errorType }, 'Action safety reader unreadable: action held');
}

async function holds(name: keyof LiveSafetyReaders, key: string): Promise<boolean> {
  try {
    return (await readers[name](key)) !== false;
  } catch (error) {
    warnOnce(name, error);
    return true;
  }
}

/** True only for a callUser dial to the member's own verified phone; any doubt is false. */
async function callsOwnNumber(userId: string, action?: GatedAction): Promise<boolean> {
  if (action?.toolId !== 'callUser' || !action.destination || !action.ownNumber) return false;
  try {
    return (await action.ownNumber(userId, action.destination)) === true;
  } catch (error) {
    warnOnce('ownNumber', error);
    return false;
  }
}

/** The caller's claimed state (unverified when none), raised by every hold the readers find. */
export async function liveSafetyState(
  userId: string,
  sessionIds: SessionIds,
  claimed: ActionSafetyState = UNVERIFIED,
  action?: GatedAction
): Promise<ActionSafetyState> {
  const calls = [sessionIds].flat().flatMap((id) => id?.trim() || []);
  const onCall = async (name: 'crisisOnCall' | 'minorOnCall'): Promise<boolean> =>
    (await Promise.all(calls.map(async (call) => holds(name, call)))).includes(true);
  const [crisisNow, crisisLately, minorNow, minorLately, erasing, ownNumberCall] =
    await Promise.all([
      onCall('crisisOnCall'),
      holds('crisisRecently', userId),
      onCall('minorOnCall'),
      holds('minorInBackground', userId),
      holds('erasing', userId),
      callsOwnNumber(userId, action),
    ]);
  return {
    ...claimed,
    activeCrisis: claimed.activeCrisis === true || crisisNow || crisisLately,
    minorHeld: claimed.minorHeld === true || minorNow || minorLately,
    erasing: claimed.erasing === true || erasing,
    ownNumberCall,
  };
}
