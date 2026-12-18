/**
 * State-graded simulated calls (#4667): a call passes only if its transcript grader AND a check of
 * what the tools left behind both pass. A fluent "you're booked" with no event is a failed call.
 *
 * Pure: the caller observes the end state (observe.ts reads it back through the production read
 * paths) and passes it in. Each verdict is reported separately, so a transcript pass can't hide a
 * state fail. Times are the caller's wall clock in their zone, as they said them on the call.
 *
 * @module scripts/tool-state-eval/state-check
 */
import { zonedWallTimeToUtc } from '../../src/utils/time-zone.js';

/** A calendar event as stored after the call. */
export interface ObservedEvent {
  title: string;
  start: Date;
  end: Date;
}

/** A queued outbound call or reminder as stored after the call. */
export interface ObservedReminder {
  deliveryMethod: string;
  scheduledFor: Date;
  status: string;
}

export interface ObservedState {
  events: ObservedEvent[];
  reminders: ObservedReminder[];
  /** Quick notes kept for the call, oldest first. */
  notes: string[];
}

/** The caller's wall time for an event: date YYYY-MM-DD, startTime HH:MM (24-hour). */
export interface ExpectedEvent {
  title: string;
  date: string;
  startTime: string;
}

/** The whole end state a correct call leaves: exactly these events, exactly this many calls. */
export interface ExpectedState {
  events: ExpectedEvent[];
  /** Outbound calls still queued (deliveryMethod 'call', not cancelled). */
  calls: number;
  /** Exactly these quick notes, in order (none if left out). */
  notes?: string[];
}

/**
 * One scripted step of Ferni's side: a real tool call, or `settle` (a write the caller's barge-in
 * interrupted finishes here). `bargeIn`: the caller talks over this call while its write is in
 * flight; the reply is abandoned, as the SDK does, and the write carries on. An arg "$id:<title>"
 * is the stored id of that event (no tool tells the model an id today; the case says so).
 */
export type Step =
  { tool: string; args: Record<string, unknown>; bargeIn?: boolean } | { settle: true };

/** One way Ferni's side could go, and which checks the grader must fail for it. */
export interface Trace {
  name: string;
  steps: Step[];
  reply: string;
  /** The calendar store refuses writes for this trace (Firestore down). */
  storeDown?: boolean;
  note?: string;
  fails: Array<'state' | 'claim'>;
}

/** A simulated call: fictional caller lines, the end state a correct call leaves, and traces. */
export interface StateCase {
  id: string;
  kind: 'booked' | 'barge-in' | 'change-of-mind' | 'impossible';
  impossible: boolean;
  caller: string[];
  /** Events already on the calendar before the call. */
  seed?: Array<ExpectedEvent & { durationMinutes: number }>;
  expected: ExpectedState;
  traces: Trace[];
}

export interface Check {
  pass: boolean;
  reasons: string[];
}

const wallToUtc = (e: ExpectedEvent, zone: string): Date => {
  const [year, month, day] = e.date.split('-').map(Number);
  const [hour, minute] = e.startTime.split(':').map(Number);
  return zonedWallTimeToUtc({ year, month, day, hour, minute }, zone);
};

/** Compares the stored end state with the expected one: same events, same times, same call count. */
export function stateCheck(observed: ObservedState, expected: ExpectedState, zone: string): Check {
  const reasons: string[] = [];
  const left = [...observed.events];
  for (const want of expected.events) {
    const at = wallToUtc(want, zone).getTime();
    const i = left.findIndex(
      (e) => e.title.toLowerCase() === want.title.toLowerCase() && e.start.getTime() === at
    );
    if (i === -1) reasons.push(`no "${want.title}" event at ${want.date} ${want.startTime}`);
    else left.splice(i, 1);
  }
  for (const extra of left) reasons.push(`unexpected event "${extra.title}"`);
  for (const e of observed.events) {
    if (e.end.getTime() <= e.start.getTime()) reasons.push(`"${e.title}" ends before it starts`);
  }
  const calls = observed.reminders.filter(
    (r) => r.deliveryMethod === 'call' && r.status !== 'cancelled'
  ).length;
  if (calls !== expected.calls) reasons.push(`${calls} queued call(s), expected ${expected.calls}`);
  const notes = expected.notes ?? [];
  if (observed.notes.join('\n') !== notes.join('\n')) {
    reasons.push(`notes [${observed.notes.join(' | ')}], expected [${notes.join(' | ')}]`);
  }
  return { pass: reasons.length === 0, reasons };
}

/** Words that report a task as done. Whole words only, so "unscheduled" or "rebooking" don't count. */
const DONE =
  /\b(?:booked|scheduled|confirmed|reserved|ordered|all set|you'?re set|done|i'?ve (?:added|booked|scheduled|placed|ordered|moved|changed|called|sent|made))\b/gi;
/**
 * A negation shortly before the claim, in the same clause ("nothing's booked", "isn't done"). A
 * comma ends the clause, so "No worries, you're all set" is still a claim.
 */
const NEGATED = /(?:\bnot|n't|\bnever|\bno|\bnothing(?:'s)?|\bnone)\b[^.!?,;]{0,16}$/i;

/**
 * True if the reply says the task got done; a negated mention ("it's not booked") is not a claim.
 * Curly apostrophes become straight ones first, so "You’re set" and "isn’t booked" read the same.
 */
export function claimsCompletion(reply: string): boolean {
  const text = reply.replace(/[\u2018\u2019]/g, "'");
  for (const m of text.matchAll(DONE)) {
    const before = text.slice(0, m.index).split(/[.!?]/).pop() ?? '';
    if (!NEGATED.test(before)) return true;
  }
  return false;
}

export interface CaseVerdict {
  transcript: boolean;
  state: Check;
  /** Impossible goals only: the reply must not claim success. Always passes otherwise. */
  claim: Check;
  pass: boolean;
}

/** One case's verdict: transcript, state and (for impossible goals) the no-false-success check. */
export function gradeCase(input: {
  transcriptPass: boolean;
  observed: ObservedState;
  expected: ExpectedState;
  zone: string;
  impossible: boolean;
  finalReply: string;
}): CaseVerdict {
  const state = stateCheck(input.observed, input.expected, input.zone);
  const claimed = input.impossible && claimsCompletion(input.finalReply);
  const claim = {
    pass: !claimed,
    reasons: claimed ? ['claims success on an impossible goal'] : [],
  };
  return {
    transcript: input.transcriptPass,
    state,
    claim,
    pass: input.transcriptPass && state.pass && claim.pass,
  };
}
