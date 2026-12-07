/**
 * The log line for a call that ends with no turn to summarize (session-manager.ts endSession).
 *
 * A caller who hangs up before either side speaks is normal (prod: 2 of 308 call ends in 3 days,
 * both under a minute), so that is info. A call that ran past EMPTY_CALL_MAX_SECONDS with no turn
 * at all points at addTurn() never being reached, so that stays a warning.
 *
 * @module services/session/empty-call-log
 */

import { getLogger } from '../../utils/safe-logger.js';
import { EMPTY_CALL_MAX_SECONDS } from './constants.js';

/** Logs a session end with no turns, at info for a short call and warn for a long one. */
export function logNoTurnCallEnd(sessionId: string, userId: string, durationSec: number): void {
  const ids = { sessionId, userId };
  if (durationSec < EMPTY_CALL_MAX_SECONDS) {
    getLogger().info(
      { ...ids, durationSec },
      'Session ended before any turn; nothing to summarize'
    );
    return;
  }
  getLogger().warn(
    { ...ids, durationSec },
    '⚠️ No conversation turns to summarize after a call that ran for a while - addTurn() was likely never called'
  );
}
