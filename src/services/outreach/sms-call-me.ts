/**
 * A "call me" text. Until 2026-10-25 every one got "I'd love to talk. Let me
 * call you now..." and no call was placed (shouldInitiateCall had no reader).
 *
 * SMS_CALL_ME=on: "call me" gets the question "Want me to call you now?", and a
 * YES within ten minutes places the call (sms-call-offer.ts). A word match alone
 * can't tell a real ask from "sure, call me 🙄", so it never dials. The one
 * exception is a text the route's screen read as a crisis: that rings at once
 * (Seth, 2026-11-06).
 *
 * The call goes through callUserAdapter.call, the same path as "Ferni, call me"
 * on a call, so calling hours, the MINOR_CARE own-call rule and the live agent
 * (CALL_USER_LIVE_AGENT) all apply. They asked for it, so no standing opt-in is
 * needed, but only a text from the account's own verified phone rings that
 * phone: an unverified or different sender gets no call.
 *
 * Whatever happens, the reply says only what was done.
 *
 * @module services/outreach/sms-call-me
 */
import { flagOn } from '../../config/env-flag.js';
import { createLogger } from '../../utils/safe-logger.js';
import { callUserAdapter } from './call-user-adapter.js';
import { toE164 } from './checkin-replies.js';
import { CALL_OFFER, isYesToCall, openCallOffer, takeCallOffer } from './sms-call-offer.js';

const log = createLogger({ module: 'SmsCallMe' });

export const CALLING = 'Calling you now.';
/** Calling hours or quiet hours deferred it (scheduleProactiveCall status 'scheduled'). */
export const CALL_SCHEDULED = "It's outside your calling hours, so I'll call when they start.";
/** No call is placed: an invitation, not a promise. */
export const NO_CALL = "I'd love to talk. Open Ferni whenever you're ready.";

type Caller = Pick<typeof callUserAdapter, 'verifiedPhone' | 'call'>;

interface TextedCaller {
  userId: string;
  from: string;
  text: string;
  /** The route's screen read this text as a crisis. */
  crisis: boolean;
}

/** What the router made of the text (inbound-router.ts handleInboundSMS). */
interface RoutedCallAsk {
  routeDecision: { agentId: string };
  shouldInitiateCall: boolean;
  callNow: boolean;
}

/** The account's verified phone when it sent this text and may be rung, else undefined. */
async function phoneToRing(who: TextedCaller, caller: Caller): Promise<string | undefined> {
  // Without CALL_HOURS_GUARD a quiet-hours call is saved as pending with nothing
  // that dials it later, so "I'll call when they start" could be false.
  if (!flagOn('SMS_CALL_ME') || !flagOn('CALL_HOURS_GUARD')) return undefined;
  const phone = await caller.verifiedPhone(who.userId);
  if (phone && toE164(who.from) === phone) return phone;
  log.info({ tail: who.from.slice(-2) }, 'Call-me text not from the verified phone; no call');
  return undefined;
}

async function placeCall(
  who: TextedCaller,
  phoneNumber: string,
  personaId: string,
  caller: Caller
): Promise<string> {
  const { userId, crisis } = who;
  try {
    const message = 'You texted asking me to call.';
    const ask = { userId, phoneNumber, message, personaId, ...(crisis && { crisis }) };
    const result = await caller.call(ask);
    if (!result.success) {
      log.warn({ userId, error: result.error }, 'Call-me text: call not placed');
      return NO_CALL;
    }
    return result.status === 'scheduled' ? CALL_SCHEDULED : CALLING;
  } catch (error) {
    log.warn({ userId, error: String(error) }, 'Call-me text: call threw');
    return NO_CALL;
  }
}

/** This is their next text after the offer (which it closes). A crisis text never waits on this. */
async function answersOffer({ userId, crisis }: TextedCaller): Promise<boolean> {
  if (crisis || !flagOn('SMS_CALL_ME')) return false;
  try {
    return await takeCallOffer(userId);
  } catch (error) {
    log.warn(
      { userId, error: String(error) },
      'Call offer could not be read; no call on this text'
    );
    return false;
  }
}

/**
 * The reply to a text that asks for a call or answers our offer of one, or null
 * for any other text. `called`: a call was placed now, or for later.
 */
export async function callMeReply(
  who: TextedCaller,
  route: RoutedCallAsk,
  caller: Caller = callUserAdapter
): Promise<{ reply: string; called?: 'now' | 'later' } | null> {
  const saidYes = (await answersOffer(who)) && isYesToCall(who.text);
  if (!saidYes && !route.shouldInitiateCall) return null;
  if (!saidYes && !route.callNow) return { reply: NO_CALL };

  const phone = await phoneToRing(who, caller);
  if (!phone) return { reply: NO_CALL };
  if (!saidYes && !who.crisis) {
    try {
      await openCallOffer(who.userId);
      return { reply: CALL_OFFER };
    } catch (error) {
      log.warn({ error: String(error) }, 'Call-me text: the offer could not be saved');
      return { reply: NO_CALL };
    }
  }
  const reply = await placeCall(who, phone, route.routeDecision.agentId, caller);
  if (reply === NO_CALL) return { reply };
  return { reply, called: reply === CALLING ? 'now' : 'later' };
}
