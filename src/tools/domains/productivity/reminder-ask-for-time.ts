/**
 * REMINDER_ASK_FOR_TIME (off by default; acts only with REMINDER_TIME_FROM_CALLER on): a reminder
 * asked for without a time is held for the call, Ferni asks when, and the caller's answer
 * completes it.
 *
 * Prod, 30 days to 2026-12-26: setReminder ran 7 times and saved nothing. Five calls had no time,
 * so the REMINDER_TIME_FROM_CALLER gate answered "Not saved... ask them when" and dropped the
 * request; in none of those calls did the model ask and call again. With this flag on:
 * - No time (or one the caller never said): the request is held for this call, and the tool tells
 *   Ferni to ask when, plainly, as his next words.
 * - setReminder called again with just a time, or with the same task, completes the held reminder,
 *   through the same gate: the time must be one the caller said, or it stays held and he asks again.
 * - A held reminder lives only in this call (keyed by the AgentSession) and for HELD_FOR_MS. It is
 *   never saved without a time.
 *
 * @module tools/domains/productivity/reminder-ask-for-time
 */
import { flagOn, type Env } from '../../../config/env-flag.js';
// eslint-disable-next-line no-restricted-imports -- ESM NodeNext has no path aliases
import { crisisRiskThisCall } from '../../../services/safety/index.js';
import { memoryHeld, userHeld } from '../../../utils/minor-care.js';
import {
  ASK_WHICH_HALF,
  recentCallerText,
  reminderTimeFromCallerOn,
  timeWords,
} from './reminder-time-heard.js';

export function reminderAskForTimeOn(env: Env = process.env): boolean {
  return reminderTimeFromCallerOn(env) && flagOn('REMINDER_ASK_FOR_TIME', env);
}

/**
 * A call nothing personal is kept from, or one with crisis risk: a care or crisis hold on the
 * session (memoryHeld, which includes careHolds), crisis risk noted or still being read
 * (crisisRiskThisCall), or a held user (userHeld). Here setReminder works as with the flag off.
 */
export function callHeld(sessionId: string | undefined, userId: string | undefined): boolean {
  if (memoryHeld(sessionId) || userHeld(userId)) return true;
  return sessionId !== undefined && crisisRiskThisCall(sessionId);
}

/** How long a held reminder waits for its time within a call. */
const HELD_FOR_MS = 15 * 60 * 1000;

type DeliveryMethod = 'sms' | 'email' | 'voice_message';

export interface HeldReminder {
  readonly message: string;
  /** How they asked to get it. Never an address: one the model names goes through its yes. */
  readonly deliveryMethod?: 'sms' | 'email' | 'voice_message';
  readonly heldAt: number;
}

/** Keyed by the AgentSession object, so a held reminder never crosses calls. */
const heldInCall = new WeakMap<object, HeldReminder>();

function sessionOf(runCtx: unknown): object | undefined {
  const session = (runCtx as { session?: unknown } | undefined)?.session;
  return typeof session === 'object' && session !== null ? session : undefined;
}

/** This call's held reminder, while it is fresh. */
function heldReminder(runCtx: unknown, now = Date.now()): HeldReminder | undefined {
  const session = sessionOf(runCtx);
  const held = session ? heldInCall.get(session) : undefined;
  return held && now - held.heldAt <= HELD_FOR_MS ? held : undefined;
}

/** The task's own words, for "the same task": "call the dentist" ~ "Call the dentist." */
const taskWords = (text: string): string[] => timeWords(text).filter((w) => w.length > 2);

function sameTask(given: string, held: string): boolean {
  const a = taskWords(given);
  const b = taskWords(held);
  if (a.length === 0 || b.length === 0) return false;
  return a.every((w) => b.includes(w)) || b.every((w) => a.includes(w));
}

/** What this setReminder call is for: its own task, or the held one it completes. */
type ReminderTarget =
  { readonly message: string; readonly held?: HeldReminder } | { readonly message: undefined };

function reminderTarget(given: string | undefined, runCtx: unknown): ReminderTarget {
  const held = heldReminder(runCtx);
  const task = given?.trim();
  if (!task) return held ? { message: held.message, held } : { message: undefined };
  return held && sameTask(task, held.message) ? { message: held.message, held } : { message: task };
}

/**
 * The task and delivery setReminder sets: its own, or those of the held reminder it completes.
 * A string is the reply instead (no task at all).
 */
export function reminderToSet(
  given: { readonly message?: string; readonly deliveryMethod?: DeliveryMethod },
  runCtx: unknown
): { readonly message: string; readonly deliveryMethod?: DeliveryMethod } | string {
  const target = reminderTarget(given.message, runCtx);
  if (target.message === undefined) return ASK_WHAT;
  return {
    message: target.message,
    deliveryMethod: given.deliveryMethod ?? target.held?.deliveryMethod,
  };
}

/** Said when setReminder has neither a task nor a held one. */
const ASK_WHAT =
  'Not saved: there is no reminder to set. Ask them what they want to be reminded about, then ' +
  'call setReminder with it.';

/**
 * Why a reminder is held: the gate's refusal (no time the caller said, or ASK_WHICH_HALF), or a
 * `when` that passed the gate but reads as no time at all ("half past five" as written).
 */
export type HoldWhy = string | { readonly unreadable: string };

/** Ferni's next line, when the reminder is held for its time. */
function askForTime(message: string, why: HoldWhy): string {
  const holding = `so I'm holding "${message}".`;
  if (typeof why === 'object') {
    return (
      `Not saved yet: "${why.unreadable}" isn't a time I can read, ${holding} Call setReminder ` +
      'again with the time they said as a clock time with a.m. or p.m. ("5:30 PM"). If they ' +
      "didn't say morning or evening, ask them which. Don't pick one for them."
    );
  }
  if (why === ASK_WHICH_HALF) {
    return (
      `Not saved yet: they didn't say morning or evening, ${holding} Your next words to them: ask ` +
      'which, plainly and briefly ("In the morning or the evening?"). When they answer, call ' +
      "setReminder with the time and a.m. or p.m. Don't pick one for them."
    );
  }
  return (
    `Not saved yet: they haven't said when, ${holding} Your next words to them: ask when they ` +
    'want it, plainly and briefly ("Sure, when should I remind you?"). When they answer, call ' +
    "setReminder with just their time, in their words. Don't pick a time for them."
  );
}

/**
 * Hold `reminder` for this call and return what Ferni says next. Null with the flag off, or with
 * no live call whose chat history could hold it (the caller's answer could never be checked).
 */
export function holdForTime(
  runCtx: unknown,
  reminder: Omit<HeldReminder, 'heldAt'>,
  why: HoldWhy,
  now = Date.now(),
  env: Env = process.env
): string | null {
  const session = sessionOf(runCtx);
  if (!reminderAskForTimeOn(env) || !session || recentCallerText(runCtx) === null) return null;
  heldInCall.set(session, { ...reminder, heldAt: now });
  return askForTime(reminder.message, why);
}

/** A crisis or care hold on the call left setReminder with no task: nothing to save, no ask. */
export const NOTHING_TO_SET = 'Not saved: there is no reminder to set.';

/**
 * `message` was saved: let go of the held reminder if this was it. Another reminder saved
 * meanwhile leaves it held. With the flag off, none is ever held.
 */
export function releaseHeld(runCtx: unknown, message: string): void {
  const session = sessionOf(runCtx);
  if (session && heldInCall.get(session)?.message === message) heldInCall.delete(session);
}
