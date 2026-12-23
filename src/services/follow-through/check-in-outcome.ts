/**
 * Whether the promised thing happened, read from the caller's answer at a
 * check-in (LIFE_OUTCOME_LEDGER), and that answer recorded on the follow-up.
 *
 * closeFromReply decides how a follow-up moves (done, replan, release); this
 * decides what happened: kept, partly or not yet. "I did some of it" is partly
 * even though its "I did" closes the follow-up. A let-it-go or an unclear
 * reply records nothing. The answer is kept as one ask on the follow-up
 * (follow-up.ts Ask: outcome and their words in brief), so the Promises panel
 * and later calls can count what was kept.
 *
 * Pure: no storage, no clock, no flags.
 *
 * @module services/follow-through/check-in-outcome
 */

import { closeFromReply } from './close-from-reply.js';
import type { Ask, CheckInOutcome, FollowUp } from './follow-up.js';
import { withoutContactDetails } from './holding.js';

/** Whole words: "partying" is not "partly". */
const PARTLY =
  /\b(partly|partially|part of it|some of it|half of it|halfway|most of it|a bit of it|got started|started on it|made a start)\b/i;

export function checkInOutcome(reply: string): CheckInOutcome | null {
  const verdict = closeFromReply(reply);
  if (verdict === 'release') return null;
  if (PARTLY.test(reply)) return 'partly';
  if (verdict === 'done') return 'kept';
  if (verdict === 'replan') return 'not-yet';
  return null;
}

/** The most of their words kept on the follow-up. */
export const SAID_MAX = 140;

/** Their answer in brief: one line, contact details blanked, clipped at a word to SAID_MAX. */
export function inBrief(reply: string): string {
  const said = withoutContactDetails(reply.replace(/\s+/g, ' ').trim());
  if (said.length <= SAID_MAX) return said;
  const cut = said.slice(0, SAID_MAX + 1).lastIndexOf(' ');
  return said.slice(0, cut > 0 ? cut : SAID_MAX).trimEnd();
}

export interface CheckInAnswer {
  readonly outcome: CheckInOutcome;
  readonly said: string;
  readonly sessionId: string;
  /** The persona that asked, when the caller of this knows it. */
  readonly personaId?: string;
}

const ANSWER_FOR: Partial<Record<CheckInOutcome, Ask['answer']>> = {
  kept: 'done',
  'not-yet': 'not-yet',
};

/** The follow-up with this check-in's answer added as one answered ask (from the opener). */
export function withCheckInAnswer(f: FollowUp, a: CheckInAnswer, now: Date): FollowUp {
  const at = now.toISOString();
  const answer = ANSWER_FOR[a.outcome];
  const ask: Ask = {
    at,
    via: 'opener',
    personaId: a.personaId ?? '',
    sessionId: a.sessionId,
    ...(answer ? { answer } : {}),
    outcome: a.outcome,
    said: a.said,
    answeredAt: at,
    by: 'live',
  };
  // updatedAt moves on so the store's lost-write check refuses a writer holding the older copy
  return { ...f, asks: [...(f.asks ?? []), ask], updatedAt: at };
}
