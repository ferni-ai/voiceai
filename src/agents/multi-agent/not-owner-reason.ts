/**
 * Why the person on a live call can't confirm a send, for the refusal the model
 * hears (outreach/not-owner-reply.ts). live-call-behaviors.ts hands it to the
 * outreach confirm gate beside speakerIsAccountOwner.
 *
 * GUEST_OWNER_RECLAIM: Ferni may ask "am I talking to <owner>?" only on a signed-in
 * app session (appSessionProvenOwner), never a phone call, a call Ferni placed or
 * a call on someone's behalf. The ask is recorded so the owner's yes clears the
 * guest (room-guests.ts).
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
 * the phone (SIP) caller in the room.
 */
export function appSessionProvenOwner(sessionId: string, dispatchOwner: boolean): boolean {
  return dispatchOwner && !isPhoneListener(sessionId);
}

export function notOwnerReason(sessionId: string, dispatchOwner: boolean): NotOwnerReason {
  return {
    guest: guestOnCall(sessionId),
    mayAsk: appSessionProvenOwner(sessionId, dispatchOwner) && !outboundPartiesFor(sessionId),
    owner: callStartFirstName(sessionId),
    asked: () => noteOwnerCheckAsked(sessionId),
  };
}
