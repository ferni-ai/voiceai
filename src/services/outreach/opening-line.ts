/**
 * What Ferni says first on a call it places for a user, and who is on the line.
 *
 * One text, used everywhere a call opens: the opener Ferni speaks once the
 * phone is answered (agents/shared/outbound-opener.ts), the reply to "Hello?"
 * the outbound prompt asks for, a silent pickup and the voicemail
 * (agents/outbound-call/call-opening.ts). It is the one, light AI disclosure:
 * fixed text, because a compliance line must not depend on a model choosing
 * to say it. Ferni is never "an assistant" to the people it calls.
 *
 * @module services/outreach/opening-line
 */

import {
  ferniIntro,
  nameAndRelation,
  openerSponsorName,
  opensByFirstName,
} from '../../utils/ferni-intro.js';
import { flagOn, type Env } from '../../config/env-flag.js';
import { reasonAfterName, type CallReason } from './opener-reason.js';

// The identity text and who is named by first name live below the tools, so makePhoneCall and
// callOnBehalf use them too (utils/ferni-intro.ts)
export { ferniIntro, nameAndRelation };

/** Who is on an on-behalf call: the person Ferni phoned, and who asked. */
export interface OutboundParties {
  /** The person on the line; undefined when the dispatcher didn't name them. */
  recipientName?: string;
  /** What they are to the user ("mom") when the contact is saved by that, not a name. */
  relation?: string;
  /** The user Ferni is calling for; never the person on the line. */
  sponsorName?: string;
  /** A personal call opens by name; a business is greeted without one. */
  personal: boolean;
  /** The dispatcher's own opening line, used when it says Ferni is an AI. */
  openingLine?: string;
  /**
   * A family check-in. The person agreed to Ferni's calls and knows who Ferni
   * is, so Ferni says its name without "<sponsor>'s AI friend" (Seth, 2026-10-18).
   */
  checkin?: boolean;
  /** The persona placing the call, as it names itself (CALL_AS_PERSONA); Ferni when unset. */
  agentName?: string;
  /** OPENER_SAYS_THE_REASON: what the user asked for, so the opener says why (opener-reason.ts). */
  reason?: CallReason;
}

/** The parties of a call, from the outbound call context's fields. */
export function partiesOf(
  call: {
    recipientName?: string;
    userName?: string;
    callType?: string;
    openingLine?: string;
    kind?: string;
    agentName?: string;
    /** ON_BEHALF_FULL_CONTEXT: "Sam's mom" on Sam's call is a relation (ferni-intro.ts). */
    fullContext?: boolean;
    objective?: string;
    purpose?: string;
  },
  env: Env = process.env
): OutboundParties {
  const requester = call.fullContext ? call.userName : undefined;
  const { name, relation } = nameAndRelation(call.recipientName, requester);
  const personal = call.callType === 'personal';
  const checkin = call.kind === 'family_checkin';
  // Without a requester, opensByFirstName already found no relation: unchanged.
  const byFirstName = opensByFirstName(call) && !relation;
  return {
    recipientName: name,
    ...(relation && { relation }),
    sponsorName: openerSponsorName(call.userName, byFirstName, env),
    personal,
    openingLine: call.openingLine,
    ...(checkin && { checkin: true }),
    ...(call.agentName && { agentName: call.agentName }),
    // Only a personal call's opener holds the reason back; a business's parties stay main's.
    ...(personal &&
      flagOn('OPENER_SAYS_THE_REASON', env) && {
        reason: { objective: call.objective, purpose: call.purpose },
      }),
  };
}

/** A dispatched opening line (a family check-in's) that replaces the opener. */
function dispatchedOpener({ openingLine, checkin }: OutboundParties): string | undefined {
  // A check-in's opener is the server's own (signed dispatch) and names no AI on purpose
  return openingLine && (checkin || /\bAI\b/.test(openingLine)) ? openingLine : undefined;
}

/**
 * OPENER_SAYS_THE_REASON, confirm first (Seth, 2026-12-04): someone saved by
 * name hears only who is calling, and for whom, until they say they are that
 * person. Whoever answers a number may not be the one it was saved for.
 */
function confirmsFirst(parties: OutboundParties): parties is OutboundParties & {
  recipientName: string;
  sponsorName: string;
  reason: CallReason;
} {
  const { reason, personal, recipientName, sponsorName } = parties;
  return Boolean(reason && personal && recipientName && sponsorName) && !dispatchedOpener(parties);
}

const capitalized = (text: string): string => `${text.charAt(0).toUpperCase()}${text.slice(1)}`;

/**
 * The opener: addresses the person on the line, introduces Ferni as the
 * user's AI friend, and says why it called. A dispatched opening line (a
 * family check-in's) is used instead when it says Ferni is an AI. The
 * disclosure half is fixed. With OPENER_SAYS_THE_REASON on, someone saved by
 * name is only asked whether it's them ("Hi, is this Linda? It's Ferni, Sam's
 * AI friend."), and the reason waits for their yes (reasonOnceConfirmed).
 */
export function outboundOpener(parties: OutboundParties): string {
  const { recipientName, relation, sponsorName, personal, reason } = parties;
  const dispatched = dispatchedOpener(parties);
  if (dispatched) return dispatched;
  const intro = ferniIntro(parties);
  if (!personal) return `Hi, ${intro}. Do you have a quick minute?`;
  if (confirmsFirst(parties)) return `Hi, is this ${recipientName}? ${capitalized(intro)}.`;
  // Saved only as "mom": ask who answered, never greet them as "mom".
  if (!recipientName && relation && sponsorName) {
    return `Hi, is this ${sponsorName}'s ${relation}? ${capitalized(intro)}. ${sponsorName} ${reasonAfterName(reason, false)}. Is now an okay time?`;
  }
  const hello = recipientName ? `Hi ${recipientName}` : 'Hi';
  return sponsorName
    ? `${hello}, ${intro}. ${sponsorName} ${reasonAfterName(reason, Boolean(recipientName))}. Is now an okay time?`
    : `${hello}, ${intro}, calling to check in on you. Is now an okay time?`;
}

/**
 * What Ferni says once the person asked "is this Linda?" says yes: "Sam
 * wanted me to say thanks for breakfast. Is now an okay time?" Undefined when
 * the opener didn't hold the reason back (flag off, a business, a contact
 * saved only as a relation, no name, a family check-in).
 */
export function reasonOnceConfirmed(parties: OutboundParties): string | undefined {
  if (!confirmsFirst(parties)) return undefined;
  return `${parties.sponsorName} ${reasonAfterName(parties.reason, true)}. Is now an okay time?`;
}
