/**
 * Whether the barge-in pause hold is skipped on this call (BARGE_IN_PAUSE_HOLD, resume-buffer.ts).
 *
 * The hold gives a short backchannel 750 ms to end before Ferni is paused; on a call with crisis
 * risk on record, or one the check can't name, that wait is not worth its cost: the pause lands at
 * first sound. The buffer takes the answer as an injected `() => boolean`, so it imports no safety
 * module. This file is the one place that reads the call's risk for it, which is why it carries a
 * crisis name: it sits in the crisis lane (`src/**\/*crisis*`) and its importers do not have to.
 *
 * @module agents/multi-agent/crisis-hold-bypass
 */
import { crisisRiskNoted, crisisRiskThisCall } from '../../services/safety/index.js';

/**
 * The `callRisk` probe for `ensureResumeBuffer`: true when the hold is skipped for this call.
 * Asked while a hold is set (`heldNow`), it counts only risk already noted on the call: a read in
 * flight there is the caller's own words being read, which happens inside every hold and would end
 * each one at once.
 */
export function holdBypassedFor(sessionId: string | undefined): (heldNow?: boolean) => boolean {
  return (heldNow) => {
    if (!sessionId) return true;
    return heldNow ? crisisRiskNoted(sessionId) : crisisRiskThisCall(sessionId);
  };
}
