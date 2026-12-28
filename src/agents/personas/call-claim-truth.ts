/**
 * A call is under way only when a call tool ran for it.
 *
 * Prod call 2026-12-28 (#6432): the caller asked Ferni to call their mom.
 * callOnBehalf answered NOT SENT YET, and seconds later Ferni said "Placing that
 * call to your mom right now." After the handoff Jordan said "I'm getting that
 * call to your mom sorted out right now" and never called the tool. Nothing was
 * dialed either time, and neither line was read as a claim.
 *
 * With CALL_CLAIM_NEEDS_DIAL=on (off by default):
 * - those shapes are call claims (call-under-way.ts, read by action-claims.ts),
 *   so after a NOT SENT YET the guard's read-back rule asks again;
 * - a held call claim with no call tool run behind it (in this reply, this
 *   turn, on this call, or a call result in the conversation) is dropped for
 *   the honest line, as GROUNDED_CLAIMS does (action-claim-guard.ts). After a
 *   handoff the next persona sees no earlier tool results, so this is what
 *   stops a teammate claiming a call that was never placed;
 * - the Director lists a NOT SENT YET result as "not sent" (director-tool-state.ts)
 *   and a note saying a call is under way is dropped (director-guard.ts).
 *
 * @module agents/personas/call-claim-truth
 */
import { flagOn, type Env } from '../../config/env-flag.js';

export function needsDial(env: Env = process.env): boolean {
  return flagOn('CALL_CLAIM_NEEDS_DIAL', env);
}
