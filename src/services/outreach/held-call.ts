/**
 * MINOR_CARE_SHARED_HOLD for proactive calls (conversational-calls.ts): no call to an account or a
 * number a call held under 18 (minor-care-shared-hold.ts), checked when it is scheduled and again
 * at the dial.
 *
 * The one exemption is the person's own in-call "call me" (call-user-adapter.ts). It is marked in
 * code with asOwnCallMe, never by the request's `reason` (free text other paths copy from their own
 * context, makeConversationalCall) or by stored data (a deferred call is re-read, unmarked, and is
 * held). It skips the hold only to the account's own verified phone, re-read here as
 * ringsWithLiveAgent does.
 *
 * A "call me" in a crisis text (asCrisisCallMe, the SMS route's screen) also rings outside calling
 * hours (Seth, 2026-11-06), and so does one in a text that got the screen's failed-read check-in
 * (SMS_CRISIS_TIMEOUT_CHECKIN). The same rule: marked in code, never by `reason` or stored data.
 *
 * @module services/outreach/held-call
 */
import { heldSender, toE164 } from './checkin-replies.js';
import { userReach } from './user-reach.js';

/** Requests the in-call "call me" adapter made, and the scheduled calls built from them. */
const ownCallMe = new WeakSet<object>();

/** call-user-adapter.ts only: this request is the caller's own "call me", asked for just now. */
export function asOwnCallMe<T extends object>(request: T): T {
  ownCallMe.add(request);
  return request;
}

/** Their own "call me", asked for just now (asOwnCallMe), or a call built from one. */
export const isOwnCallMe = (call: object): boolean => ownCallMe.has(call);

const crisisCallMe = new WeakSet<object>();

/** call-user-adapter.ts only: a text the SMS screen answered asked for this call; it rings now, whatever the hours. */
export function asCrisisCallMe<T extends object>(request: T): T {
  crisisCallMe.add(request);
  return request;
}

/**
 * Tag lookup only, not a crisis read: call-user-adapter.ts marked this call (asCrisisCallMe)
 * because sms-crisis-screen.ts read the text as a crisis, or gave it the failed-read check-in
 * (SMS_CRISIS_TIMEOUT_CHECKIN: fails closed toward reaching them), so calling hours do not apply.
 */
export const markedCrisisCallMe = (call: object): boolean => crisisCallMe.has(call);

/** The call built from `from` (the scheduled record) keeps its marks, in this process only. */
export function carryOwnCallMe(from: object, to: object): void {
  if (ownCallMe.has(from)) ownCallMe.add(to);
  // A crisis call-me's failed dial is not retried (pending-call-handoff.ts)
  if (crisisCallMe.has(from)) crisisCallMe.add(to);
}

/** This call must not ring: the account or the number is held, unless it is their own "call me". */
export async function heldCall(call: { userId: string; phoneNumber: string }): Promise<boolean> {
  if (!(await heldSender(call.userId, call.phoneNumber))) return false;
  if (!ownCallMe.has(call)) return true;
  const { phone } = await userReach(call.userId, 'voice_call', { standingOptIn: false });
  return !phone || phone !== toE164(call.phoneNumber);
}
