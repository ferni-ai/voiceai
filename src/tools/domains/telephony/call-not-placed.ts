/**
 * Calls that never started, so callOnBehalf says so plainly, never "I'm calling her now":
 * - the on-behalf initiator rejects with AGENT_NOT_JOINED when Ferni's agent never joined the
 *   call's room, so nothing was dialled (services/outreach/agent-join.ts);
 * - it resolves with no call id (empty, blank or not a string), so no call exists to ring, to
 *   watch or to report on (#4746). An empty result is a failure, never done. requireCallId
 *   rejects it inside the initiator call, so placeOrHold (services/outreach/deferred-calls.ts)
 *   starts no result watch on it and treats a held call it was replacing as for any other throw.
 *
 * @module tools/domains/telephony/call-not-placed
 */

/** The error code for "no agent joined, nothing rang". */
export const AGENT_NOT_JOINED = 'agent_not_joined';

/** What callOnBehalf answers when no agent joined. */
export const NO_AGENT_REPLY =
  "I couldn't place that call just now, so it didn't ring. Want me to try again in a minute?";

/** The error code for "the initiator gave no call id, so no call started". */
const CALL_NOT_STARTED = 'call_not_started';

/** What callOnBehalf answers, as a structured failure, when no call started. Nothing retries it. */
export const NOT_STARTED_REPLY =
  "I couldn't start that call, so it didn't ring. Want me to try again?";

/** Whether `error` is the initiator's "no agent joined" rejection (matched by code). */
export function isAgentNotJoined(error: unknown): boolean {
  return (error as { code?: unknown } | null)?.code === AGENT_NOT_JOINED;
}

/** Whether `error` is requireCallId's "no call id, nothing started" rejection (matched by code). */
export function isCallNotStarted(error: unknown): boolean {
  return (error as { code?: unknown } | null)?.code === CALL_NOT_STARTED;
}

/** The initiator's call id, or a CALL_NOT_STARTED rejection when there is none to ring. */
export function requireCallId(callId: unknown): string {
  if (typeof callId === 'string' && callId.trim() !== '') return callId;
  throw Object.assign(new Error('On-behalf initiator returned no call id'), {
    code: CALL_NOT_STARTED,
  });
}
