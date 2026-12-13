/**
 * What the model is told when a text, call or email is refused because the person
 * on the line isn't the proven account owner (outreach-confirm.ts).
 *
 * Prod 2026-12-13: one line on the owner's own signed-in call that named them in
 * the third person put a "guest" on the line for the rest of the call, and every
 * later send was refused with "only the account owner can confirm this, and they
 * aren't on the line". Ferni said it couldn't make phone calls.
 *
 * GUEST_OWNER_RECLAIM=on (kill switch): the reply says why. With a guest on a
 * signed-in app call, Ferni asks whether it's the owner, and the owner's yes clears
 * the guest (room-guests.ts); on a phone call Ferni says the owner can send it from
 * the app. Off: the old line.
 *
 * @module tools/domains/communication/outreach/not-owner-reply
 */

import type { Env } from '../../../../config/env-flag.js';
import { guestOwnerReclaimOn } from '../../../../utils/guest-names-owner.js';

/** Why the person on the line can't confirm a send, from the live call (not-owner-reason.ts). */
export interface NotOwnerReason {
  /** ROOM_GUESTS or NAME_GUEST_NAMES_OWNER put someone besides the owner on the line. */
  guest: boolean;
  /** A signed-in app session, never a phone call: the owner's own yes may clear the guest. */
  mayAsk: boolean;
  /** The owner's first name, if known. */
  owner?: string;
  /** Ferni is asking whether it's the owner: the yes that follows may clear the guest. */
  asked?: () => void;
}

/** The reply before GUEST_OWNER_RECLAIM, and with it off. */
export const NOT_OWNER_BEFORE =
  "Nothing was sent: only the account owner can confirm this, and they aren't on the line.";

const NEVER_CANT = "Don't say you can't make calls or send messages.";

/** The refusal to a speaker who isn't the owner; `reasonFor` is called only with the reclaim on. */
export function notOwnerReply(
  reasonFor: (() => NotOwnerReason) | undefined,
  env: Env = process.env
): string {
  if (!guestOwnerReclaimOn(env)) return NOT_OWNER_BEFORE;
  const reason = reasonFor?.();
  const owner = reason?.owner ?? 'the account owner';
  if (!reason?.guest) {
    return (
      'Nothing was sent: only the account owner can confirm this, and this call is not confirmed ' +
      `as theirs. Tell the caller, in a few words: "I can only send that for the account owner." ${NEVER_CANT}`
    );
  }
  const why = `Nothing was sent: someone other than ${owner} may be on the line, so only ${owner}'s own yes can send this.`;
  if (!reason.mayAsk) {
    return (
      `${why} Tell the caller, in a few words: "Someone else may be on the line, so ${owner} can ` +
      `send that from the app." ${NEVER_CANT}`
    );
  }
  reason.asked?.();
  return (
    `${why} Ask plainly, in a few words: "Before I send that, am I talking to ${owner}?" ` +
    `If they say yes, ask for the send again. ${NEVER_CANT}`
  );
}
