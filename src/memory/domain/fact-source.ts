/**
 * Where a dynamic_facts record came from, read from its `source` field, and
 * whether it holds the caller's own words. Pure: no I/O, no flags.
 *
 * Only two writers keep what the caller said as they said it: "remember
 * that..." (dynamic/remembered-facts.ts) and a correction the caller gave
 * (recall/memory-control.ts). Everything else (deep extraction, the call
 * sweep, session summaries) is Ferni's reading of the call, which can be
 * a paraphrase or an inference, so it is never "you said".
 *
 * @module memory/domain/fact-source
 */

/** The caller asked Ferni to remember it, in their words. */
export const CALLER_ASSERTED = 'caller_asserted';
/** The caller corrected a remembered fact; the new value is theirs. */
export const USER_CORRECTION = 'user-correction';

/** True when the record holds the caller's own words, not Ferni's reading of them. */
export function inCallersWords(source: unknown): boolean {
  return source === CALLER_ASSERTED || source === USER_CORRECTION;
}
