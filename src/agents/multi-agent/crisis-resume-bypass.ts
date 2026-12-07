/**
 * Tells the patched LiveKit SDK whether this call has crisis risk on record, so a backchannel
 * word said while Ferni's reply is paused is answered there, not dropped (BACKCHANNEL_CRISIS_GUARD,
 * #4585). A "yes" to a safety question is the same word as a "yes" that means "go on"; on a call
 * with crisis risk it is treated as the answer.
 *
 * The SDK patch cannot import app code, so the answer rides on the AgentSession it already holds
 * (`agentSession.__ferniCrisisCall`). This file is the one place that reads the call's risk for
 * it, which is why it carries a crisis name: it sits in the crisis lane and its importer
 * (live-call-behaviors.ts) does not have to.
 *
 * The risk is crisisRiskThisCall with the turn's own words as `latest`: risk noted on the call
 * (a pattern, the crisis script, a classifier read that stood, a soft check-in) and reads of
 * earlier turns still in flight count; the read of this very turn, which runs on every turn, does
 * not. A call with no session id counts as risk.
 *
 * @module agents/multi-agent/crisis-resume-bypass
 */
import { crisisRiskThisCall } from '../../services/safety/index.js';

/** What the SDK patch reads on the session: true when this turn should not be dropped. */
type CrisisCallProbe = (latest: string) => boolean;

/** The probe for one call: crisis risk on record, not counting this turn's own read. */
function crisisCallProbe(sessionId: string | undefined): CrisisCallProbe {
  // A throw here reaches the patched SDK, which counts it as risk too.
  return (latest) => (sessionId ? crisisRiskThisCall(sessionId, latest) : true);
}

/** Put the probe on the session the patched AgentActivity reads (`this.agentSession`). */
export function installCrisisCallProbe(session: object, sessionId: string | undefined): void {
  (session as { __ferniCrisisCall?: CrisisCallProbe }).__ferniCrisisCall =
    crisisCallProbe(sessionId);
}
