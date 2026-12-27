/**
 * When a remembered fact holds, from the time the caller gave with it
 * (MEMORY_VALIDITY, #4664). "Interview Thursday" told on a Monday is still
 * ahead on Tuesday and over by Friday; "staying with my sister until May"
 * stops being true in May. The extractor keeps the caller's words
 * (temporalContext); this turns them into instants on the caller's own
 * calendar, so recall can say where the fact stands now:
 *
 * - an event still ahead or under way ("Thursday", "next month"): validAt =
 *   its start, invalidAt = its end;
 * - "until X", any kind of fact: invalidAt = X's start (it holds already, so
 *   no validAt).
 *
 * Only those. A relationship or attribute with a time ("married last year")
 * did not stop being true when that time ended, and an event told as already
 * over gets nothing: either would close a fact that still holds.
 *
 * The zone is the caller's own, from the call (utils/caller-time-zone.ts).
 * With none known there are no fields: a UTC or server day can be the wrong
 * day for the caller, and a wrong date is worse than none. A time the resolver
 * is unsure of (certainty 'ambiguous') gives no fields either.
 *
 * Closing a fact a newer one contradicts is fact-supersession.ts's job; it
 * writes invalidAt there (closingTime below), never deletes.
 *
 * @module memory/dynamic/fact-validity
 */
import { flagOn, type Env } from '../../config/env-flag.js';
import { personFlagOn } from '../../config/person-flag.js';
import {
  resolveTime,
  sentenceTense,
  warmTemporalParser,
  type ResolvedTime,
} from '../../understanding/index.js';
import { userTimeZone } from '../../utils/caller-time-zone.js';
import { isValidTimeZone } from '../../utils/time-zone.js';

/** MEMORY_VALIDITY. */
export function memoryValidityOn(env: Env = process.env): boolean {
  return flagOn('MEMORY_VALIDITY', env);
}

/** When a fact starts and stops being true, as ISO instants; either may be absent. */
interface Validity {
  validAt?: string;
  invalidAt?: string;
}

const UNTIL = /^(?:.*\s)?(?:until|till|til)\s+(.+)$/i;
const SINCE = /\bsince\b/i;

const iso = (ms: number): string => new Date(ms).toISOString();

/**
 * The validity a fact's time words give, said at `saidAt` by a caller in
 * `timeZone` (a valid zone: extractionValidity checks it). `value` is the
 * fact's own text, read only for its tense ("had an interview Thursday" is the
 * Thursday just gone); `factType` is the extractor's. Empty when there is no
 * time, the time is ambiguous, or the rules above give nothing. The date
 * parser must be warm: "next month" and month names need it; weekdays don't.
 */
function validityOf(
  when: string | undefined,
  value: string,
  saidAt: number,
  timeZone: string,
  factType?: string
): Validity {
  if (!when?.trim()) return {};
  const tense = sentenceTense(`${value} ${when}`);
  const read = (phrase: string): ResolvedTime | null => {
    const t = resolveTime(phrase, saidAt, timeZone, { tense });
    return t && t.certainty !== 'ambiguous' ? t : null;
  };
  const until = UNTIL.exec(when)?.[1];
  if (until !== undefined) {
    const end = read(until);
    return end && end.start > saidAt ? { invalidAt: iso(end.start) } : {};
  }
  // "since March" says when it began, and the resolver reads it forward: no end to take.
  if (factType !== 'event' || SINCE.test(when)) return {};
  const t = read(when);
  return t && t.endExclusive > saidAt
    ? { validAt: iso(t.start), invalidAt: iso(t.endExclusive) }
    : {};
}

/** When one extracted fact holds, from its time words and its own text. */
export type ValidityReader = (fact: {
  temporalContext?: string;
  value: string;
  factType?: string;
}) => Validity;

/**
 * The extractor's reader for one turn: undefined with MEMORY_VALIDITY off for
 * this caller (as their call had it, person-flag.ts) or with no zone known for
 * their call, so the stored facts are as before. Times are read from when the
 * turn was said, not when extraction ran.
 */
export async function extractionValidity(
  userId: string,
  job: { sessionId: string; timestamp: Date | string }
): Promise<ValidityReader | undefined> {
  if (!(await personFlagOn(userId, 'MEMORY_VALIDITY'))) return undefined;
  const zone = userTimeZone({ sessionId: job.sessionId, userId });
  const saidAt = new Date(job.timestamp).getTime();
  // No zone known: no fields, never a UTC or server day.
  if (!isValidTimeZone(zone) || !Number.isFinite(saidAt)) return undefined;
  await warmTemporalParser();
  return (f) => validityOf(f.temporalContext, f.value, saidAt, zone, f.factType);
}

/**
 * When a fact a newer one replaces stopped being true: when the newer one
 * began (its validAt), else when it was learned (extractedAt), never later
 * than an end the older fact already had, and never before the older fact
 * began (its validAt, else extractedAt): a fact cannot end before it started.
 */
export function closingTime(
  older: { validAt?: string; extractedAt?: string; invalidAt?: string },
  newer: { validAt?: string; extractedAt: string }
): string {
  const at = newer.validAt && newer.validAt < newer.extractedAt ? newer.validAt : newer.extractedAt;
  const end = older.invalidAt && older.invalidAt < at ? older.invalidAt : at;
  const began = older.validAt ?? older.extractedAt;
  return began && end < began ? began : end;
}
