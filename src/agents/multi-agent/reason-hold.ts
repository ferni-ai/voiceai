/**
 * When the caller's own reason for a plan (FOLLOW_THROUGH_REASONS) is held back for the rest of
 * the call: once a crisis signal shows on the call (the same check that holds the self note), or
 * the caller brings hard news (a loss, a diagnosis, a break-up: turn-candor's hardNews). Handing
 * back "so I can keep up with my grandkids" to someone whose dad just died would land as pressure.
 * Latched, never released mid-call; no call id or a failed check holds it too. The recall hook
 * runs its whole note through `shown`, so the opener's thread and the call check-in both lose it.
 *
 * @module agents/multi-agent/reason-hold
 */

import { hardNews } from '../personas/turn-candor.js';
import { withoutTheirReasons } from '../../services/follow-through/index.js';
import { errorFields } from '../../utils/error-class.js';
import { createLogger } from '../../utils/safe-logger.js';
import { crisisSignalOnCall } from './recall-note.js';

const log = createLogger({ module: 'ReasonHold' });

export interface ReasonHold {
  /** A caller transcript of this call. */
  heard(said: string): void;
  held(): boolean;
  /** The note as it may go out: every reason taken back out while held. */
  shown(note: string | null): string | null;
}

export function createReasonHold(sessionId: string | undefined): ReasonHold {
  let held = !sessionId;
  return {
    heard(said) {
      if (held || !said.trim() || !sessionId) return;
      try {
        held = hardNews(said) || crisisSignalOnCall(sessionId, said);
      } catch (error) {
        log.warn(errorFields(error), 'Reason hold check failed; holding it'); // never the words
        held = true;
      }
      if (held) log.info({}, 'Follow-up reason held for this call');
    },
    held: () => held,
    shown: (note) => (held && note ? withoutTheirReasons(note) : note),
  };
}
