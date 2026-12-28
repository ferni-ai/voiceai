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
import { holdsContentBack, readRecentCrisis } from '../../services/safety/index.js';

/**
 * True when a recent crisis signal holds personal content back (the opener here, the
 * after-call card in api/routes/call-remembered). A failed read holds it back too.
 */
export async function recentCrisisHoldsContent(
  db: Firestore,
  userId: string,
  now?: Date
): Promise<boolean> {
  return holdsContentBack(await readRecentCrisis(db, userId, { mode: 'holdsContent', now }));
}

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
    recentCrisisHoldsContent(db, userId, opts.now),
    forgottenTopicsOrNull(userId), // memory_state/forgotten, shared at call start
  ]);
  const item = picked.followUp ?? picked.note;
  // Topics that can't be read hold the opener back, as a forgotten one would.
  if (!item || crisis || !forgotten || isForgotten(item.text, forgotten)) {
    return undefined;
  }
  return { text: item.text, item };
}
