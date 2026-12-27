/**
 * A confirmed outbound action is held on a call that has noted crisis risk
 * (crisis-call-risk.ts crisisRiskNoted), whatever UNIFIED_ACTION_GATE says: the
 * call or text the owner said yes to is not placed on that call. A raise-only
 * hold with no flag. It only ever stops a send.
 *
 * Settled risk only, as holdBypassedFor reads it while held: the owner's own
 * yes may still be being read when the action runs, and a read in flight is
 * not a hold. With no session id there is no call risk to read.
 *
 * The one place outreach-confirm.ts reads the call's risk, which is why it
 * carries a crisis name: it sits in the crisis lane (`src/**\/*crisis*`).
 *
 * @module tools/domains/communication/outreach/confirm-crisis-hold
 */
// eslint-disable-next-line no-restricted-imports -- ESM NodeNext has no path aliases
import { crisisRiskNoted, IN_DANGER_NOW } from '../../../../services/safety/index.js';
import { getLogger } from '../../../../utils/safe-logger.js';
import { liveSessionIdOf } from '../../../registry/live-session.js';
import type { ToolContext } from '../../../registry/types.js';

const log = getLogger();

/**
 * What the model is told when the action is held: nothing went out, and where to turn. Kept
 * under 300 characters: a server-sent action's note quotes at most that much of it
 * (outreach-confirm-family.ts failedNote), and the 988 line is last.
 */
const HELD_REPLY =
  "Nothing was sent, and it won't be on this call. Say you didn't place it, and that they can " +
  `reach that person themselves right now. If they may be in danger: ${IN_DANGER_NOW}`;

/**
 * The held reply when this call (the live session running the tool, else the
 * one it was built with) has noted crisis risk; undefined when it may go ahead.
 */
export function heldOnCrisisCall(
  toolId: string,
  ctx: ToolContext,
  opts: unknown
): string | undefined {
  const sessionId = liveSessionIdOf(opts) ?? ctx.sessionId;
  if (!sessionId || !crisisRiskNoted(sessionId)) return undefined;
  log.info({ toolId }, 'OUTREACH_CONFIRM: held on this call, nothing sent');
  return HELD_REPLY;
}

/**
 * Whether an action's result is the held reply. A server-sent action's note then gives that reply
 * as it is (outreach-server-confirm.ts), never the failed note's offer to try again.
 */
export function isConfirmHeldReply(result: unknown): result is string {
  return result === HELD_REPLY;
}
