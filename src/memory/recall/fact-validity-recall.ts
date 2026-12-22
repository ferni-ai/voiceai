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
import { flagOn, type Env } from '../../config/env-flag.js';
import { eventState, sentenceTense, type EventState } from '../../understanding/index.js';
import { resolveBiTemporalRecalls } from '../domain/index.js';
import { memoryValidityOn } from '../dynamic/fact-validity.js';

/** When a recalled fact started and stopped being true (ISO), with MEMORY_VALIDITY on. */
export interface FactValidity {
  validAt?: string;
  invalidAt?: string;
  /** Set by the nightly validity job once the fact's window has ended. */
  validityState?: string;
  /** Caller-calendar date label written by the nightly job (e.g. "Thursday (Dec 3)"). */
  pastDateLabel?: string;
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
    ...(typeof doc.validityState === 'string' && { validityState: doc.validityState }),
    ...(typeof doc.pastDateLabel === 'string' && { pastDateLabel: doc.pastDateLabel }),
  };
}

/** True when the fact's invalidAt has passed or the nightly job marked it past. */
export function isClosed(fact: FactValidity, now: number): boolean {
  if (fact.validityState === 'past') return true;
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
 * fields) is coming up, under way or already happened (with the caller-zone
 * date label when the nightly job recorded it); a fact with only an end that
 * has passed is no longer true. Nothing else is marked.
 */
export function validityMark(fact: FactValidity, now: number): string {
  const [start, end] = [Date.parse(fact.validAt ?? ''), Date.parse(fact.invalidAt ?? '')];
  if (Number.isFinite(start) && Number.isFinite(end) && start < end) {
    const state =
      fact.validityState === 'past' ? 'past' : eventState({ start, endExclusive: end }, now);
    if (state === 'past' && fact.pastDateLabel) {
      return `${MARKS.past} (on ${fact.pastDateLabel})`;
    }
    return MARKS[state];
  }
  return (Number.isFinite(end) && end <= now) || fact.validityState === 'past'
    ? ' [no longer true]'
    : '';
}

export interface TemporalRecallCandidate extends FactValidity {
  readonly id: string;
  /** Optional subject+attribute key (e.g. "user:employer") to collapse superseded duplicates. */
  readonly factKey?: string;
  readonly value?: string;
  readonly updatedAtMs?: number;
  readonly confidence?: number;
}

/**
 * Remove closed/superseded facts from a live recall list unless the caller is
 * asking about the past, and collapse duplicate factKeys to the freshest record.
 * When `MEMORY_BI_TEMPORAL` is on, uses cardinality-aware bi-temporal resolution
 * so multi-valued attributes and contested immutable facts are preserved.
 */
export function filterSupersededRecalls<T extends TemporalRecallCandidate>(
  items: readonly T[],
  turnText: string,
  now: number = Date.now(),
  env: Env = process.env
): T[] {
  const pastQuery = asksAboutPast(turnText);
  if (flagOn('MEMORY_BI_TEMPORAL', env)) {
    return resolveBiTemporalRecalls(items, { pastQuery, now });
  }

  const kept: T[] = [];
  const newestByKey = new Map<string, T>();

  for (const item of items) {
    if (!pastQuery && isClosed(item, now)) continue;
    if (!item.factKey) {
      kept.push(item);
      continue;
    }
    const prev = newestByKey.get(item.factKey);
    const prevTs = prev?.updatedAtMs ?? (prev?.validAt ? Date.parse(prev.validAt) : 0);
    const curTs = item.updatedAtMs ?? (item.validAt ? Date.parse(item.validAt) : 0);
    if (!prev || curTs >= prevTs) {
      newestByKey.set(item.factKey, item);
    }
  }

  return [...kept, ...newestByKey.values()];
}
