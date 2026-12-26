/**
 * What the owner is told about a held call (deferred-calls.ts) whose words don't need its clocks.
 *
 * @module services/outreach/held-call-replies
 */
import { flagOn, type Env } from '../../config/env-flag.js';

/** A held call whose time is no longer known here: nothing dialed, never "calling now" (#1415). */
export function heldCallReply(contactName: string): string {
  return `Nothing was dialed yet: it's not a good hour to call ${contactName}, so the call is held for a better time.`;
}

/**
 * CALL_HELD_NOT_FAILED: a call held over a quiet-all-day window (holdForCallHours, recheckAt) is
 * one more look on their next day, dropped if that day is still quiet, so this promises no ring.
 * Undefined when the flag is off or the hold is not such a one.
 */
export function recheckReply(
  hold: { recheck?: true; lateNow?: true },
  contactName: string,
  when: string,
  say: string,
  env: Env = process.env
): string | undefined {
  if (!hold.recheck || hold.lateNow || !flagOn('CALL_HELD_NOT_FAILED', env)) return undefined;
  return (
    `Nothing was dialed yet: ${contactName} has no good hour for a call today, so nothing ` +
    `rings today. I'll look again ${when}, and call only if that day allows it. Don't promise ` +
    `the caller a time it will ring.${say}`
  );
}
