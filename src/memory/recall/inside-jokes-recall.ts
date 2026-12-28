/**
 * Shared bits on the recall side: whether they're shown at all (INSIDE_JOKES)
 * and which ones touch what the caller is saying now.
 */

import { flagOn, type Env } from '../../config/env-flag.js';
import type { InsideJokeRef } from '../../types/profile/inside-joke.js';
import { isForgotten } from '../domain/forgotten.js';
import { jokeExpired, jokeWords, lineKey } from '../operations/inside-jokes.js';

/**
 * INSIDE_JOKES=on lets Ferni bring back a bit the two of them really shared
 * (off by default). Only things the summarizer saw land in a past call qualify,
 * never stock jokes, so Ferni can't fake a history it doesn't have.
 */
export function insideJokesEnabled(env: Record<string, string | undefined> = process.env): boolean {
  return env.INSIDE_JOKES === 'on';
}

/** A phrase of theirs (SHARED_WORDS), not a joke: it is stored with the words of its subject. */
export const isSharedWords = (bit: InsideJokeRef): bit is InsideJokeRef & { when: string[] } =>
  bit.when !== undefined;

/** At most this many jokes, and as many shared phrases, come from past calls. */
const MAX_PER_KIND = 3;

/** The stored item as a bit, or undefined: bare strings from older summaries have no line. */
function readBit(item: unknown): InsideJokeRef | undefined {
  if (!item || typeof item !== 'object' || jokeExpired(item)) return undefined; // a year on: gone
  const { bit, quote, speaker, when } = item as Partial<Record<keyof InsideJokeRef, unknown>>;
  if (typeof bit !== 'string' || typeof quote !== 'string' || !bit.trim()) return undefined;
  if (speaker !== 'user' && speaker !== 'assistant') return undefined;
  if (quote.trim().split(/\s+/).length < 3) return undefined;
  const cues = Array.isArray(when) ? { when: when.map(String) } : {};
  return { bit: bit.trim(), quote: quote.trim(), speaker, ...cues };
}

const sameBit = (a: InsideJokeRef, b: InsideJokeRef): boolean =>
  a.bit.toLowerCase() === b.bit.toLowerCase() || lineKey(a.quote) === lineKey(b.quote);

/**
 * The most recent bits in these summaries (newest first), each with its line on file. Shared
 * phrases are left out unless SHARED_WORDS is on.
 */
export function sharedBitsFrom(
  summaries: ReadonlyArray<Record<string, unknown>>,
  forgotten: string[],
  env: Env = process.env
): InsideJokeRef[] {
  const wordsOn = flagOn('SHARED_WORDS', env);
  const stored = summaries.flatMap((s): unknown[] =>
    Array.isArray(s.insideJokes) ? s.insideJokes : []
  );
  const kept: InsideJokeRef[] = [];
  for (const item of stored) {
    const bit = readBit(item);
    if (!bit || (isSharedWords(bit) && !wordsOn) || kept.some((k) => sameBit(k, bit))) continue;
    if (kept.filter((k) => isSharedWords(k) === isSharedWords(bit)).length >= MAX_PER_KIND)
      continue;
    // A forgotten topic keeps a bit out whether it's in the bit's words, its line or its cues.
    if (!isForgotten([bit.bit, bit.quote, ...(bit.when ?? [])].join(' '), forgotten))
      kept.push(bit);
  }
  return kept;
}

/**
 * How the recall note brings these bits up. A phrase is said in place of the plain words, never
 * announced: worded this way it won 88% of blind pairs, 82% as one more bit in the list (#6344).
 */
export function bitsNote(bits: readonly InsideJokeRef[]): string[] {
  const jokes = bits.filter((b) => !isSharedWords(b)).map((b) => `- ${b.bit}`);
  const phrases = bits.filter(isSharedWords).map(({ bit, quote, speaker }) => {
    const said = `${speaker === 'user' ? 'they' : 'you'} said: "${quote}"`;
    return `Words only you two share, from a past call: "${bit}" (${said}). If they say exactly what you mean about what was just said, use them in place of the plain words, in passing, the way old friends do. Never quote them, explain them or say you remember them. If you have to stretch for it, leave them out.`;
  });
  const listed =
    'Bits you two actually share from past calls. Bring one back only if it fits naturally, at most once this call, and never explain it:';
  return [...(jokes.length > 0 ? [listed, ...jokes] : []), ...phrases];
}

/**
 * The bits to bring back on this turn: the turn shares two distinctive words
 * with the bit's line, or one word that the bit itself names. One shared word
 * alone is how a greeting would match, so it doesn't count.
 */
export function jokesForTurn(jokes: InsideJokeRef[], text: string): InsideJokeRef[] {
  const said = jokeWords(text);
  return jokes.filter((j) => {
    const shared = [...jokeWords(j.quote)].filter((w) => said.has(w));
    return shared.length >= 2 || shared.some((w) => jokeWords(j.bit).has(w));
  });
}

/**
 * The first bit that fits this turn and isn't in usedBitsThisCall, or null. With
 * KEEPSAKE_ARTIFACTS on, the recall hook offers this one bit instead of every match,
 * once a call (jokeOffered). It passes no opts: nothing sets crisisRisk or
 * heavyDistress yet, so this does not hold a bit back on a heavy turn.
 */
export function pickSafeLoreCallback(
  jokes: InsideJokeRef[],
  text: string,
  opts: {
    crisisRisk?: boolean;
    heavyDistress?: boolean;
    usedBitsThisCall?: ReadonlySet<string>;
  } = {}
): InsideJokeRef | null {
  if (opts.crisisRisk || opts.heavyDistress) return null;
  const matches = jokesForTurn(jokes, text).filter((j) => !opts.usedBitsThisCall?.has(j.bit));
  return matches[0] ?? null;
}
