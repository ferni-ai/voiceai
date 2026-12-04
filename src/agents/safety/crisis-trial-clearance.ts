/**
 * Whether a reply request is clear of crisis handling, for the dev model trial
 * (CASCADE_TRIAL_MODEL, model-provider/trial-lane.ts). Only a clear request may go to a model
 * other than today's; every other request keeps today's routing.
 *
 * Fails closed: unknown is never clear. A request is clear only when the gate sent it on a call
 * with a session id, passed this turn live, the call has had no guided or replaced turn, no
 * crisis risk is noted on the call, no classifier verdict is pending (this turn's own included,
 * whatever CRISIS_GATE_FAIL_CLOSED says) and no crisis read is in flight (this turn's words
 * included). (The trial lane itself refuses a request marked for the main model.) A reader that
 * throws is not clear.
 *
 * Sticky: once a call has had a crisis decision (a guided or replaced turn, or a held verdict that
 * decided or failed), every later request on that call stays on today's model, past the call
 * risk's TTL and on any session object with that call id.
 *
 * A held reply the trial model wrote goes out only after a clean read (heldTrialReplyCleared):
 * a read that failed, timed out or found risk sends the turn back to today's model.
 *
 * @module agents/safety/crisis-trial-clearance
 */
import { crisisGuidedTurn, crisisRiskThisCall } from '../../services/safety/index.js';
import type { TrialClearance } from '../model-provider/lane-request.js';
import { sessionScope } from '../personas/crisis-gate-words.js';
import { crisisDecidedOn, crisisVerdictPending } from './crisis-gate-signal.js';

/** A reply held until this turn's own classifier verdict settles (crisis-gate-hold.ts). */
interface HeldVerdict {
  verdict: Promise<unknown>;
  latest: string;
}

/** Verdicts whose held reply the trial model wrote. */
const trialHolds = new WeakSet<object>();

/** Calls that had a crisis decision: today's model for the rest of the call (see the top). */
const keptOnMain = new Set<string>();
const KEPT_MAX = 10_000;

function keepOnMain(call: string): void {
  keptOnMain.delete(call);
  keptOnMain.add(call);
  // Bounded: the oldest call goes first; its session object still holds crisisDecidedOn.
  if (keptOnMain.size > KEPT_MAX) keptOnMain.delete(keptOnMain.values().next().value as string);
}

/** The call's id when no crisis handling has touched it, else undefined. */
function untouchedCall(session: object): string | undefined {
  const { userData } = session as { userData?: unknown };
  const call = sessionScope(userData);
  if (call === undefined || keptOnMain.has(call)) return undefined;
  if (crisisGuidedTurn(userData) || crisisDecidedOn(session)) {
    keepOnMain(call);
    return undefined;
  }
  return call;
}

/** Whether a request on `session` may leave today's model: see the top. */
function clearOfCrisis(session: object): boolean {
  try {
    const call = untouchedCall(session);
    if (call === undefined || crisisVerdictPending(session) !== null) return false;
    return !crisisRiskThisCall(call);
  } catch {
    return false;
  }
}

/** A held verdict that decides anything but 'pass', or fails, keeps its call on today's model. */
function keepOnDecision(session: object, held: HeldVerdict | undefined): void {
  if (!held) return;
  try {
    // An unreadable call id: nothing to key, and clear() refuses that call anyway.
    const call = sessionScope((session as { userData?: unknown }).userData);
    if (call === undefined) return;
    held.verdict.then(
      (d) => {
        const action = (d as { action?: unknown } | null | undefined)?.action;
        if (action !== undefined && action !== 'pass') keepOnMain(call);
      },
      () => keepOnMain(call)
    );
  } catch {
    // Never throws into the gate's reply path.
  }
}

/**
 * The clearance the gate puts on a reply request it sends on `session` (lane-request.ts), held on
 * `held` when this turn's reply waits for its own verdict. The trial asks it at the model.
 */
export function trialClearance(session: object, held?: HeldVerdict): TrialClearance {
  keepOnDecision(session, held);
  return {
    callId: () => sessionScope((session as { userData?: unknown }).userData),
    clear: () => clearOfCrisis(session),
    noteTrialWrote: () => {
      if (held) trialHolds.add(held.verdict);
    },
  };
}

/**
 * Whether the reply `held` holds may go out once its verdict settled with no decision: always,
 * unless the trial model wrote it; then only after a clean read (no risk noted, no decision).
 */
export function heldTrialReplyCleared(session: object, held: HeldVerdict): boolean {
  if (!trialHolds.has(held.verdict)) return true;
  try {
    const call = untouchedCall(session);
    return call !== undefined && !crisisRiskThisCall(call, held.latest);
  } catch {
    return false;
  }
}
