/**
 * Why the person on a live call can't confirm a send, for the refusal the model
 * hears (outreach/not-owner-reply.ts). live-call-behaviors.ts hands it to the
 * outreach confirm gate beside speakerIsAccountOwner.
 *
 * GUEST_OWNER_RECLAIM: Ferni may ask "am I talking to <owner>?" only on a signed-in
 * app session (appSessionProvenOwner), never a phone call, a call Ferni placed (with or
 * without PLACED_CALL_NOT_OWNER_PROOF) or a call on someone's behalf. The ask is recorded
 * so the owner's yes clears the guest (room-guests.ts).
 *
 * @module agents/multi-agent/not-owner-reason
 */

import type { NotOwnerReason } from '../../tools/domains/communication/outreach/index.js';
import { callStartFirstName, guestOnCall, noteOwnerCheckAsked } from '../personas/room-guests.js';
import { outboundPartiesFor } from '../shared/outbound-opener.js';
import { isPhoneListener } from '../shared/performance/phone-voice-profile.js';

/**
 * A signed-in app session proven by its dispatch (web_auth, firebase or sponsored), never a
 * phone call. `dispatchOwner` (no phone recognition, not a call Ferni placed) comes from
 * live-call-behaviors.ts whyNotOwner, because caller-recognition.ts is a layer up; this adds
 * the phone (SIP) caller in the room and a call Ferni placed (placedByFerni below).
 */
function appSessionProvenOwner(
  sessionId: string,
  dispatchOwner: boolean,
  call?: CallSession
): boolean {
  return dispatchOwner && !isPhoneListener(sessionId) && !placedByFerni(call);
}

/** The live call's session: voice-agent-entry records placedCall on its userData. */
export interface CallSession {
  readonly userData?: unknown;
}

/**
 * Ferni placed this call, whatever PLACED_CALL_NOT_OWNER_PROOF says: the flag gates only
 * caller-recognition.ts's own record. A session with no userData (AgentSession throws) counts
 * as placed, so the question is never asked on a call nobody can vouch for.
 */
function placedByFerni(call: CallSession | undefined): boolean {
  try {
    // Source of truth: verified-caller.ts onPlacedCall, read here by shape (no services import).
    return (
      call === undefined ||
      (call.userData as { placedCall?: unknown } | null | undefined)?.placedCall === true
    );
  } catch {
    return true;
  }
}

export function notOwnerReason(
  sessionId: string,
  dispatchOwner: boolean,
  call?: CallSession
): NotOwnerReason {
  return {
    guest: guestOnCall(sessionId),
    mayAsk: appSessionProvenOwner(sessionId, dispatchOwner, call) && !outboundPartiesFor(sessionId),
    owner: callStartFirstName(sessionId),
    asked: () => noteOwnerCheckAsked(sessionId),
  };
}
