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
 * - an earlier reply on the call that told of a call counts as its run (withCallSaidBefore),
 *   so a teammate after a handoff never denies a call that went out;
 * - a call claim that names 988 or 911 stays as said (action-claims.ts), and never vouches for a
 *   later one;
 * - the Director lists a NOT SENT YET result as "not sent" (director-tool-state.ts)
 *   and a note saying a call is under way is dropped (director-guard.ts).
 *
 * @module agents/personas/call-claim-truth
 */
import { flagOn, type Env } from '../../config/env-flag.js';
import { claimedAction } from './action-claims.js';
import { namesHelpLine } from './call-under-way.js';
import { splitSaidBy } from './said-by.js';
import { recentSpoken } from './spoken-words.js';

export function needsDial(env: Env = process.env): boolean {
  return flagOn('CALL_CLAIM_NEEDS_DIAL', env);
}

/**
 * The call kinds already backed on this call, plus a call when an earlier reply (this
 * persona's, or one before a handoff, marked "(Name said:)") told of one. Those lines went
 * through this guard, so a false one was never said; after a handoff the talk is all that is
 * left of a call that rang (verifier review, Dec 28: never deny a call that went out).
 */
export function withCallSaidBefore<K extends string>(
  kinds: Set<K | 'call'>,
  chatCtx: { items: readonly unknown[] },
  env: Env
): Set<K | 'call'> {
  if (!needsDial(env) || kinds.has('call')) return kinds;
  const said = recentSpoken(chatCtx, 'assistant').some((line) =>
    (splitSaidBy(line)?.text ?? line)
      .split(/(?<=[.!?])\s+/)
      .some((sentence) => !namesHelpLine(sentence, env) && claimedAction(sentence, env) === 'call')
  );
  return said ? new Set([...kinds, 'call']) : kinds;
}
