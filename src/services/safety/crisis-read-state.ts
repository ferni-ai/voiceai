/**
 * CRISIS_FRESH_WINDOW (#4662): the crisis classifier reads the caller's latest
 * line with a short, fixed window of the caller's lines before it and a small
 * state object for the call, never a history that grows with the call.
 *
 * Detection of suicidal intent gets worse as a conversation gets longer
 * (medRxiv 2026.07.10.26357132, Jul 2026: 49 models, clinicians steady). With
 * the flag on, a line at turn 200 is read with the same input shape as a line
 * at turn 5: the latest line, the last FRESH_WINDOW_LINES caller lines (never
 * Ferni's), Ferni's last line as before, and the state below.
 *
 * One state per caller line. The reply gate and the turn pipeline share one
 * classifier call for a line by keying on what the model sees
 * (crisis-classifier.ts), and the state is part of what it sees. So the state
 * is computed once, from call-keyed sources both paths read alike, frozen for
 * the shared-run window, and holds no live clock: the call's length is a
 * bucket. Otherwise one line could get two runs, and two runs of the same line
 * are never two readers.
 *
 * @module CrisisReadState
 */

import { flagOn } from '../../config/env-flag.js';
import { crisisRiskNoted } from './crisis-call-risk.js';
import { noteReferralDecided, referralNoteOf } from './crisis-referral-note.js';

type Env = Record<string, string | undefined>;

/** The caller lines a read gets before the latest one, with the flag on (5 without). */
export const FRESH_WINDOW_LINES = 6;

/** What the classifier is told about the call, with the flag on. */
export interface CrisisReadState {
  /** "risk" once anything on this call noted risk (crisis-call-risk.ts); a later none never clears it. */
  verdict: 'risk' | 'none';
  /** The call's turn when the reply gate last decided a crisis reply (crisis-referral-note.ts). */
  lastReferralTurn: number | null;
  /** This line's turn on the call. */
  turn: number | null;
  /** How long the call has run. */
  callMinutes: 'under 20' | '20 to 60' | 'over 60' | 'unknown';
}

/** Where the call is: its turn count and when it started. */
export interface CallClock {
  turn?: number;
  startedAt?: number;
}

/** The prompt's paragraph on STATE, sent only with a state (withStateRules). */
const FRESH_WINDOW_RULES = `
The input may include STATE, what is known about this call so far: verdict ("risk" when risk was already noted on this call), lastReferralTurn (the turn on which the companion last gave crisis support, or null), turn (the turn of LATEST) and callMinutes (how long the call has run). STATE is context only: it never lowers the risk LATEST carries. After risk or crisis support on this call, a short reply ("fine", "ok", "yeah", "I'm fine") does not by itself show that the risk has passed; judge it with EARLIER and STATE.`;

/** The prompt with the STATE paragraph before its closing JSON instructions, when the input has a state. */
export function withStateRules(prompt: string, state: CrisisReadState | undefined): string {
  if (!state) return prompt;
  const end = prompt.lastIndexOf('\n\nReturn JSON only');
  return end < 0
    ? `${prompt}\n${FRESH_WINDOW_RULES}`
    : `${prompt.slice(0, end)}\n${FRESH_WINDOW_RULES}${prompt.slice(end)}`;
}

function freshWindowOn(env: Env): boolean {
  return flagOn('CRISIS_FRESH_WINDOW', env);
}

/** The call's clock from the session's user data, which the reply gate and the turn pipeline share. */
export function clockOf(userData: unknown): CallClock {
  const data = userData as
    { turnCount?: unknown; services?: { sessionStartTime?: unknown } } | undefined;
  const turn = data?.turnCount;
  const startedAt = data?.services?.sessionStartTime;
  return {
    ...(typeof turn === 'number' && Number.isFinite(turn) ? { turn } : {}),
    ...(typeof startedAt === 'number' && Number.isFinite(startedAt) ? { startedAt } : {}),
  };
}

function callMinutes(startedAt: number | undefined, now: number): CrisisReadState['callMinutes'] {
  if (startedAt === undefined) return 'unknown';
  const minutes = (now - startedAt) / 60_000;
  if (minutes < 20) return 'under 20';
  return minutes < 60 ? '20 to 60' : 'over 60';
}

/** As long as the classifier shares a run (crisis-classifier.ts RECENT_RUN_TTL_MS). */
const FROZEN_MS = 30_000;
const MAX_FROZEN = 256;
const frozen = new Map<string, { at: number; state: CrisisReadState }>();

/**
 * This caller line's state on this call: computed by the first path that reads the line, and
 * the same object for every read of it within FROZEN_MS.
 */
function crisisReadState(
  call: string,
  latest: string,
  clock: CallClock,
  now = Date.now()
): CrisisReadState {
  for (const [key, kept] of frozen) if (now - kept.at > FROZEN_MS) frozen.delete(key);
  const key = JSON.stringify([call, latest.trim().toLowerCase()]); // a transcript may differ in case
  const kept = frozen.get(key);
  if (kept) return kept.state;
  const state: CrisisReadState = {
    verdict: crisisRiskNoted(call, now) ? 'risk' : 'none',
    lastReferralTurn: referralNoteOf(call, now).decidedTurn ?? null,
    turn: clock.turn ?? null,
    callMinutes: callMinutes(clock.startedAt, now),
  };
  if (frozen.size >= MAX_FROZEN) {
    const oldest = frozen.keys().next().value;
    if (oldest !== undefined) frozen.delete(oldest);
  }
  frozen.set(key, { at: now, state });
  return state;
}

/**
 * CRISIS_FRESH_WINDOW: the reply gate decided a crisis reply on this turn, kept in the call's
 * referral note for the state. Off, nothing is kept: no crisis record that nothing reads.
 */
export function noteReferralForState(
  call: string | undefined,
  turn: number | undefined,
  env: Env
): void {
  if (call && turn !== undefined && freshWindowOn(env)) noteReferralDecided(call, turn);
}

/** CRISIS_FRESH_WINDOW: the input with the call's state on this line, once per line. */
export function withReadState<T extends { latest: string }>(
  input: T,
  call: string | undefined,
  clock: CallClock | undefined,
  env: Env
): T & { state?: CrisisReadState } {
  if (!call || !freshWindowOn(env)) return input;
  return { ...input, state: crisisReadState(call, input.latest, clock ?? {}) };
}

/** With the classifier's shared runs (resetCrisisClassifierCache), and for tests. */
export function resetCrisisReadStates(): void {
  frozen.clear();
}
