/**
 * When the caller's own reason for a plan (FOLLOW_THROUGH_REASONS) is held back for the rest of
 * the call: once a crisis signal shows on the call (the same check that holds the self note), or
 * the caller brings hard news (a loss, a diagnosis, a break-up: turn-candor's hardNews). Handing
 * back "so I can keep up with my grandkids" to someone whose dad just died would land as pressure.
 * Latched, never released mid-call; no call id or a failed check holds it too. The recall hook
 * runs its whole note through `shown`, so the opener's thread and the call check-in both lose it,
 * and sendRecall rewrites the notes already in the chat (recall-note.ts dropHeldReasons).
 *
 * @module agents/multi-agent/reason-hold
 */

import { hardNews } from '../personas/turn-candor.js';
import { withoutTheirReasons } from '../../services/follow-through/index.js';
import { errorFields } from '../../utils/error-class.js';
import { createLogger } from '../../utils/safe-logger.js';
import { crisisSignalOnCall } from './recall-note.js';

const log = createLogger({ module: 'ReasonHold' });

/** Who has reasons held on the call running in this process (one call per worker). */
const heldFor = new Set<string>();

/** Whether this caller's reasons are held on their call now: notes already sent are rewritten. */
export function reasonsHeldFor(userId: string | undefined): boolean {
  return userId !== undefined && heldFor.has(userId);
}

export interface ReasonHold {
  /** A caller transcript of this call. */
  heard(said: string): void;
  held(): boolean;
  /** The note as it may go out: every reason taken back out while held. */
  shown(note: string | null): string | null;
}

export function createReasonHold(sessionId: string | undefined, userId?: string): ReasonHold {
  let held = !sessionId;
  if (userId) heldFor.delete(userId); // a new call starts unheld
  return {
    heard(said) {
      if (held || !said.trim() || !sessionId) return;
      try {
        held = hardNews(said) || crisisSignalOnCall(sessionId, said);
      } catch (error) {
        log.warn(errorFields(error), 'Reason hold check failed; holding it'); // never the words
        held = true;
      }
      if (!held) return;
      if (userId) heldFor.add(userId);
      log.info({}, 'Follow-up reason held for this call');
    },
    held: () => held,
    shown: (note) => (held && note ? withoutTheirReasons(note) : note),
  };
}
