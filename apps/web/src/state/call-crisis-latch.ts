/**
 * Whether the call that just ended raised a crisis, for what the screen shows
 * after it.
 *
 * The crisis face hold (ui/face/crisis-face-hold.ts) is released when the call
 * ends, so it is already off by the time the after-call card draws. This latch
 * outlives the call: `observeCrisisSignal` (app/crisis-face.ts) sets it on any
 * crisis or safety message, and it stays set through the call's end and its
 * after-call card. It clears only when the next call starts (onCallStarted,
 * app/call-end.ts); an agent rejoining the same call does not clear it.
 *
 * The after-call card skips its optional asks (push-ask.ts, phone-ask.ts)
 * while it is set.
 *
 * @module state/call-crisis-latch
 */

let raised = false;
let ended = false;

/** A crisis or safety message arrived during this call. */
export function noteCallCrisis(): void {
  raised = true;
  ended = false;
}

/** The call is over; the latch holds until the next one starts. */
export function noteCallEndedForCrisis(): void {
  ended = true;
}

/** A call reached the agent: a new call clears the last one's crisis. */
export function noteCallStartedForCrisis(): void {
  if (!ended) return;
  raised = false;
  ended = false;
}

/** True when the current or just-ended call carried a crisis signal. */
export function callRaisedCrisis(): boolean {
  return raised;
}
