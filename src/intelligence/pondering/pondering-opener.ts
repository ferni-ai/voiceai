/**
 * The one pondered thing a call may open on (pondering-reader.ts picks it),
 * held back when opening on it would be wrong:
 * - a crisis lately, or a history that can't be read (safety/recent-crisis.ts):
 *   that call opens plainly;
 * - a topic they asked Ferni to forget since the pass ran.
 *
 * Off unless PONDERING=on.
 *
 * @module intelligence/pondering/pondering-opener
 */
import type { Firestore } from 'firebase-admin/firestore';
import { forgottenTopicsOrNull, isForgotten } from '../../memory/index.js';
import { isPonderingOn, type PonderFollowUp, type PonderNote } from './pondering.js';
import { readPonderingForGreeting } from './pondering-reader.js';
import { CRISIS_QUIET_DAYS } from '../../services/human-transfer/crisis-signals.js';
import { holdsContentBack, readRecentCrisis } from '../../services/safety/index.js';

export { CRISIS_QUIET_DAYS };

export interface OpenerAsk {
  text: string;
  item: PonderFollowUp | PonderNote;
}

/** The pondered thing the opener may ask about, or undefined. Reads in parallel. */
export async function ponderingForOpener(
  db: Firestore,
  userId: string,
  opts: { now?: Date; env?: Record<string, string | undefined> } = {}
): Promise<OpenerAsk | undefined> {
  if (!isPonderingOn(opts.env ?? process.env)) return undefined;
  const [picked, crisis, forgotten] = await Promise.all([
    readPonderingForGreeting(db, userId, opts),
    readRecentCrisis(db, userId, { mode: 'holdsContent', now: opts.now }),
    forgottenTopicsOrNull(userId), // memory_state/forgotten, shared at call start
  ]);
  const item = picked.followUp ?? picked.note;
  // Topics that can't be read hold the opener back, as a forgotten one would.
  if (!item || holdsContentBack(crisis) || !forgotten || isForgotten(item.text, forgotten)) {
    return undefined;
  }
  return { text: item.text, item };
}
