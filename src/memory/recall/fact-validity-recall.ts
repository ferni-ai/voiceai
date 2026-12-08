/**
 * Recall's side of fact validity (MEMORY_VALIDITY, #4664; the fields are
 * written by memory/dynamic/fact-validity.ts). A fact whose invalidAt has
 * passed is no longer true and is left out, unless the turn asks about the
 * past ("how did the interview go?", "where did I live before?"). A dated
 * event is marked with where it stands now, so "interview Thursday" told on a
 * Monday reads as coming up on Tuesday and as already happened on Friday.
 *
 * The past check is the tense helper plus a short list of whole words, not a
 * classifier of its own.
 *
 * @module memory/recall/fact-validity-recall
 */
import type { Env } from '../../config/env-flag.js';
import { eventState, sentenceTense, type EventState } from '../../understanding/index.js';
import { memoryValidityOn } from '../dynamic/fact-validity.js';

/** When a recalled fact started and stopped being true (ISO), with MEMORY_VALIDITY on. */
export interface FactValidity {
  validAt?: string;
  invalidAt?: string;
}

/** Words that ask about how things were, as whole words. */
const PAST_WORDS = /\b(?:before|used to|previously|ago|anymore|back then)\b/i;

/** True when the turn asks about how things were. */
export function asksAboutPast(text: string): boolean {
  return sentenceTense(text) === 'past' || PAST_WORDS.test(text);
}

/** The stored validity fields, read only with MEMORY_VALIDITY on (off: recall as before). */
export function validityFields(doc: Record<string, unknown>, env: Env = process.env): FactValidity {
  if (!memoryValidityOn(env)) return {};
  return {
    ...(typeof doc.validAt === 'string' && { validAt: doc.validAt }),
    ...(typeof doc.invalidAt === 'string' && { invalidAt: doc.invalidAt }),
  };
}

/** True when the fact's invalidAt has passed. */
export function isClosed(fact: FactValidity, now: number): boolean {
  const end = fact.invalidAt ? Date.parse(fact.invalidAt) : NaN;
  return Number.isFinite(end) && end <= now;
}

const MARKS: Record<EventState, string> = {
  upcoming: ' [coming up, not happened yet]',
  ongoing: ' [under way now]',
  past: ' [already happened]',
};

/**
 * Where a dated fact stands at `now`, for the recall note: an event (both
 * fields) is coming up, under way or already happened; a fact with only an
 * end that has passed is no longer true. Nothing else is marked.
 */
export function validityMark(fact: FactValidity, now: number): string {
  const [start, end] = [Date.parse(fact.validAt ?? ''), Date.parse(fact.invalidAt ?? '')];
  if (Number.isFinite(start) && Number.isFinite(end) && start < end) {
    return MARKS[eventState({ start, endExclusive: end }, now)];
  }
  return Number.isFinite(end) && end <= now ? ' [no longer true]' : '';
}
