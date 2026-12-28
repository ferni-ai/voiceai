/**
 * The one answer to "did this caller have a crisis lately?" (#4922): crisis, none, or unknown.
 * A failed read, or no database, is `unknown`, never `none`.
 *
 * Two reads, kept apart on purpose:
 * - `holdsContent`: should pondered or remembered content be held back? Counts quiet-only
 *   records (CRISIS_QUIET_FROM_GATE), the minor_care_holds quietUntil, and the quiet this
 *   process holds before its write is stored. Callers hold back on anything but `none`
 *   (holdsContentBack), so an unreadable history holds back.
 * - `remembersEvents`: which crises may a reply mention? Crisis-level events only; a
 *   quiet-only record is never one, so it never becomes "I remember last time".
 *
 * The crisis_signals store, its crisis-level rule and the in-process quiet live in
 * human-transfer/crisis-signals.ts.
 *
 * @module services/safety/recent-crisis
 */
import {
  CRISIS_QUIET_DAYS,
  crisisLevelSignalsSince,
  quietHereUntil,
  quietHoldUntil,
  type CrisisEventRecord,
} from '../human-transfer/crisis-signals.js';
import { createLogger } from '../../utils/safe-logger.js';

const log = createLogger({ module: 'recent-crisis' });
const DAY_MS = 86_400_000;

/** `crises`: crisis-level events in the window, newest first (empty when only a hold counts). */
export type RecentCrisis =
  { state: 'crisis'; crises: CrisisEventRecord[] } | { state: 'none' } | { state: 'unknown' };

export type RecentCrisisMode = 'holdsContent' | 'remembersEvents';

type Db = Parameters<typeof crisisLevelSignalsSince>[0];

/** The caller's recent crisis state for one read mode; never throws. */
export async function readRecentCrisis(
  db: Db | null | undefined,
  userId: string,
  {
    mode,
    days = CRISIS_QUIET_DAYS,
    now = new Date(),
  }: { mode: RecentCrisisMode; days?: number; now?: Date }
): Promise<RecentCrisis> {
  const holds = mode === 'holdsContent';
  if (holds && quietHereUntil(userId) > now.getTime()) return { state: 'crisis', crises: [] };
  if (!db) return { state: 'unknown' };
  try {
    const since = new Date(now.getTime() - days * DAY_MS);
    const [crises, quietUntil] = await Promise.all([
      crisisLevelSignalsSince(db, userId, since, { withQuietOnly: holds }),
      holds ? quietHoldUntil(db, userId) : 0,
    ]);
    if (crises.length > 0 || quietUntil > now.getTime()) return { state: 'crisis', crises };
    return { state: 'none' };
  } catch (error) {
    log.warn({ error: String(error), userId, mode }, 'Crisis history unreadable: unknown');
    return { state: 'unknown' };
  }
}

/** Content gates hold back unless the history is known to be clear. */
export function holdsContentBack(recent: RecentCrisis): boolean {
  return recent.state !== 'none';
}
