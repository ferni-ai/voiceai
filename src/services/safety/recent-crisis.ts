/**
 * The one answer to "did this caller have a crisis lately?" (#4922): crisis, none, or unknown.
 * A failed read, or no database, is `unknown`, never `none`.
 *
 * One read mode so far, `holdsContent`: should pondered or remembered content be held back?
 * It counts quiet-only records (CRISIS_QUIET_FROM_GATE), the minor_care_holds quietUntil, and
 * the quiet this process holds before its write is stored. Callers hold back on anything but
 * `none` (holdsContentBack), so an unreadable history holds back. A second mode, for which
 * crises a reply may mention, comes with its first caller (#4922 part 2).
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

export type RecentCrisisMode = 'holdsContent';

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
  if (quietHereUntil(userId) > now.getTime()) return { state: 'crisis', crises: [] };
  if (!db) return { state: 'unknown' };
  try {
    const since = new Date(now.getTime() - days * DAY_MS);
    const [crises, quietUntil] = await Promise.all([
      crisisLevelSignalsSince(db, userId, since),
      quietHoldUntil(db, userId),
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
