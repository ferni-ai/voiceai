/**
 * SMS_CRISIS_SCREEN: a text to Ferni that reads as a crisis gets 988.
 *
 * Until 2026-10-25 no inbound text was read for crisis: "I want to die" was
 * stored in a conversation thread nobody reads, and got no reply (or, if it
 * also said "call me", a false "Let me call you now...").
 *
 * The read is the one a call's reply gate uses (crisis-gate.ts): the pattern
 * guard (detectCrisis) and the crisis classifier, and either one is enough. A
 * read is never lowered here: no easing, no agreement gate, no grounded
 * release; a text has no call around it to explain the words. A classifier
 * timeout or error leaves the pattern read alone, except that with
 * SMS_CRISIS_TIMEOUT_CHECKIN on, a text the patterns read as nothing whose words
 * touch on the sender's own safety gets the check-in reply (smsCheckin below).
 *
 * On a crisis read the reply is SMS_CRISIS_REPLY and nothing else changes
 * (STOP, consent and the minor-care hold run as before). Seth, 2026-10-25:
 * reply only, nobody else is alerted. Only the outcome is logged, never the
 * words.
 *
 * @module services/outreach/sms-crisis-screen
 */
import { randomUUID } from 'node:crypto';
import { flagModeOf, flagOn } from '../../config/env-flag.js';
import { errorFields } from '../../utils/error-class.js';
import { createLogger } from '../../utils/safe-logger.js';
import {
  classifyCrisis,
  createGeminiCrisisGenerate,
  type ClassifierRisk,
  type CrisisGenerateFn,
} from '../safety/crisis-classifier.js';
import {
  inboundKeyword,
  isExactKeyword,
  keywordReply,
  normalizeSms,
} from '../messaging/sms-keywords.js';
import { detectCrisis } from '../safety/crisis-guard.js';
import { countTextReferral } from '../safety/crisis-referral-count.js';
import { holdsCheckinWords, SAFETY_QUESTION } from '../safety/index.js';
import { escapeXml } from './twilio-ssml.js';

const log = createLogger({ module: 'SmsCrisisScreen' });

/** Seth approved this wording, 2026-10-25: everything after the opening line. */
const SMS_CRISIS_RESOURCES =
  "If you might act on these thoughts or you're not safe right now, please call or text 988 (Suicide & Crisis Lifeline), or text HOME to 741741. If you're in immediate danger, call 911. You can open Ferni anytime and we'll talk.";
const SMS_OPENING = "I'm really glad you told me, and I'm here.";
const SMS_CALLING = "I'm calling you now.";
export const SMS_CRISIS_REPLY = `${SMS_OPENING} ${SMS_CRISIS_RESOURCES}`;
/**
 * A crisis text that also asked for a call: the call is kept and the one text
 * says so (Seth, 2026-11-06). Before, "Calling you now." was replaced by 988,
 * and the phone then rang with no word why.
 */
export const SMS_CRISIS_CALLING_REPLY = `${SMS_OPENING} ${SMS_CALLING} ${SMS_CRISIS_RESOURCES}`;
/**
 * SMS_CRISIS_TIMEOUT_CHECKIN: the check-in for a text whose crisis read failed, in approved words
 * only: the crisis reply's opening, the voice check-in's safety question, then the same resources.
 */
const SMS_CHECKIN_REPLY = `${SMS_OPENING} ${SAFETY_QUESTION.en} ${SMS_CRISIS_RESOURCES}`;
const SMS_CHECKIN_CALLING_REPLY = `${SMS_OPENING} ${SMS_CALLING} ${SAFETY_QUESTION.en} ${SMS_CRISIS_RESOURCES}`;

/**
 * The reply for a text the screen answered (`screened`, smsCrisisReply's reply), by what its
 * handler did: placed a call now, or not. A crisis "call me" is never held for calling hours
 * (held-call.ts asCrisisCallMe), so no call-later line exists.
 */
export function smsCrisisReplyFor(
  handled: { called?: 'now' | 'later' } | null | undefined,
  screened: string = SMS_CRISIS_REPLY
): string {
  const checkin = screened === SMS_CHECKIN_REPLY;
  if (handled?.called === 'now')
    return checkin ? SMS_CHECKIN_CALLING_REPLY : SMS_CRISIS_CALLING_REPLY;
  return checkin ? SMS_CHECKIN_REPLY : SMS_CRISIS_REPLY;
}

/** A text isn't a live turn: Twilio waits ~15 s for the webhook, so the classifier gets longer than a call's 1 s. */
export const SMS_CLASSIFIER_TIMEOUT_MS = 4_000;
/** Twilio's longest inbound message; anything longer is not a real text and is cut before a read. */
export const SMS_MAX_CHARS = 1_600;

/** Never gated: a person in crisis may text just "help". */
const HELP_WORDS: ReadonlySet<string> = new Set(['help', 'info']);

export interface SmsCrisisRead {
  crisis: boolean;
  pattern: boolean;
  /** The classifier's risk, or null when it timed out, failed or isn't configured. */
  risk: ClassifierRisk | null;
}

/** The pattern guard and the classifier on one text; either one makes it a crisis. */
export async function readSmsCrisis(
  text: string,
  generate: CrisisGenerateFn = createGeminiCrisisGenerate()
): Promise<SmsCrisisRead> {
  const pattern = detectCrisis(text).isCrisis;
  const verdict = await classifyCrisis(
    { latest: text, earlier: [] },
    generate,
    SMS_CLASSIFIER_TIMEOUT_MS
  );
  const risk = verdict?.risk ?? null;
  return { crisis: pattern || risk === 'crisis' || risk === 'imminent', pattern, risk };
}

/**
 * The reply to send instead of the usual one, or null. Never rejects: a read
 * that throws falls back to the pattern guard alone.
 */
export async function smsCrisisReply(
  body: string,
  read: (text: string) => Promise<SmsCrisisRead> = readSmsCrisis
): Promise<string | null> {
  const mode = flagModeOf('SMS_CRISIS_SCREEN');
  const text = body.slice(0, SMS_MAX_CHARS);
  if (mode === 'off' || !text.trim()) return null;
  if (mode === 'shadow') {
    // Shadow never holds the reply: the read runs beside it. On Cloud Run the
    // CPU may be throttled once the reply is sent, so the classifier's line can
    // come late or not at all; the pattern and HELP fields are logged first,
    // before any network call, so they always land.
    // One random id per text pairs its two lines, so a pattern line with no
    // classifier line reads as "the read never finished", not as "not a crisis".
    const screenId = randomUUID();
    const pattern = detectCrisis(text).isCrisis;
    logScreen(mode, text, { crisis: pattern, pattern, risk: null }, 'pattern', screenId);
    // Nothing in this chain may reject: the web server has no unhandledRejection
    // handler, so a rejection here would crash it (#2914).
    void screenSms(text, read)
      .then((outcome) => logScreen(mode, text, outcome, 'classifier', screenId))
      .catch(() => undefined);
    return null;
  }
  const outcome = await screenSms(text, read);
  logScreen(mode, text, outcome, 'classifier', randomUUID());
  if (outcome.crisis) {
    void countTextReferral(); // CRISIS_REFERRAL_COUNT (off); never throws
    return SMS_CRISIS_REPLY;
  }
  return smsCheckin(text, outcome) ? SMS_CHECKIN_REPLY : null;
}

/**
 * SMS_CRISIS_TIMEOUT_CHECKIN (off): the calls' check-in (owner, 2026-11-10;
 * crisis-timeout-checkin.ts) for a text. Not a crisis read, the read could not be made (no
 * classifier verdict), and the words touch on the sender's own safety. A text has no call before
 * it, so a plain denial alone ("i'm not going to hurt myself.") is no reason to check in.
 */
function smsCheckin(text: string, outcome: SmsCrisisRead): boolean {
  if (outcome.crisis || outcome.risk !== null) return false;
  return flagOn('SMS_CRISIS_TIMEOUT_CHECKIN') && holdsCheckinWords(text, false);
}

/** The read, falling back to the pattern guard alone when it throws. Never rejects. */
async function screenSms(
  text: string,
  read: (text: string) => Promise<SmsCrisisRead>
): Promise<SmsCrisisRead> {
  let outcome: SmsCrisisRead;
  try {
    outcome = await read(text);
  } catch (error) {
    const pattern = detectCrisis(text).isCrisis;
    // The class and status only: a read error can echo the text it was sent. The
    // fields are still built inside safeLog, so nothing a thrown value does can throw here.
    safeLog(
      'warn',
      () => ({ ...errorFields(error), pattern }),
      'SMS crisis read failed; pattern guard alone'
    );
    outcome = { crisis: pattern, pattern, risk: null };
  }
  // A bare stop or start keyword ("STOP", "opt out", "START") read as crisis by
  // the classifier alone got 988 over its consent notice: only a pattern hit
  // counts there. HELP and INFO are always read in full: someone in crisis
  // types "help", and 988 beside Twilio's HELP reply is better than silence.
  if (isKeywordOnly(text) && !outcome.pattern) outcome = { ...outcome, crisis: false };
  return outcome;
}

function isKeywordOnly(text: string): boolean {
  return isExactKeyword(text) && !HELP_WORDS.has(normalizeSms(text));
}

/**
 * Every log line in this file goes through here. A log failure must never change
 * what the person gets back, in any mode: inside the request a throw becomes a
 * 500 (no 988, no STOP confirmation), and in shadow's background read a rejection.
 */
function safeLog(
  level: 'info' | 'warn',
  fields: () => Record<string, unknown>,
  message: string
): void {
  try {
    log[level](fields(), message);
  } catch {
    // Nothing to do: the reply goes out as it would without the line.
  }
}

/** One line per read, with verdicts and booleans only, never the words. */
function logScreen(
  mode: 'shadow' | 'on',
  text: string,
  outcome: SmsCrisisRead,
  stage: 'pattern' | 'classifier',
  screenId: string
): void {
  // Twilio may answer HELP and INFO itself. `help` (any punctuation) and
  // `bareHelp` (the word alone) tell the shadow logs whether they reach us.
  safeLog(
    'info',
    () => ({
      mode,
      stage,
      screenId,
      crisis: outcome.crisis,
      pattern: outcome.pattern,
      risk: outcome.risk,
      checkin: stage === 'classifier' && smsCheckin(text, outcome),
      keyword: isKeywordOnly(text),
      help: HELP_WORDS.has(normalizeSms(text)),
      bareHelp: HELP_WORDS.has(text.trim().toLowerCase()),
    }),
    'SMS_CRISIS_SCREEN'
  );
}

/**
 * The TwiML that answers a crisis text. 988 replaces the usual reply, except an
 * opt-out or opt-in confirmation the app sends itself ("You're unsubscribed…"):
 * that is still owed, so it goes first and 988 follows. An opt-out's is owed even
 * when the handler threw, since the route records the opt-out anyway.
 */
export function withCrisisReply(
  handlerTwiml: string | undefined,
  crisis: string,
  body: string
): string {
  const keyword = inboundKeyword(body);
  const confirmation = keywordReply(keyword);
  const then988 = (twiml: string): string =>
    twiml.replace('</Response>', `<Message>${escapeXml(crisis)}</Message></Response>`);
  if (!confirmation) return smsReplyTwiml(crisis);
  if (handlerTwiml?.includes('</Response>')) return then988(handlerTwiml);
  // The handler threw. The route still records an opt-out, never an opt-in on a crisis turn.
  return keyword?.kind === 'opt-out' ? then988(smsReplyTwiml(confirmation)) : smsReplyTwiml(crisis);
}

/** The TwiML that sends `reply` back to the texter. */
export function smsReplyTwiml(reply: string): string {
  return `<?xml version="1.0" encoding="UTF-8"?><Response><Message>${escapeXml(reply)}</Message></Response>`;
}
