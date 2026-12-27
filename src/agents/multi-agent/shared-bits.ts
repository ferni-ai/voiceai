/**
 * When a shared bit comes back on a call: once at most, on a turn that touches it.
 *
 * An inside joke waits for words from its line (INSIDE_JOKES). A phrase of their own
 * (SHARED_WORDS) waits for its subject, by meaning. The margins were set on 36 turns about a
 * phrase's subject and 36 about other small news (#6344); the one store's model spreads less.
 *
 * With SHARED_WORDS on nothing comes back once the caller has said something hard, and a phrase
 * comes back on about half the calls it could: every time would be one more stock line.
 */
import { flagOn, type Env } from '../../config/env-flag.js';
import {
  isSharedWords,
  jokesForTurn,
  MATCH_LIMITS,
  oneStoreVectorsOn,
  pickSafeLoreCallback,
  type MatchLimits,
  type RecallItem,
  type SemanticIndex,
} from '../../memory/index.js';
import type { InsideJokeRef } from '../../types/profile/inside-joke.js';
import { seededChance } from '../../utils/seeded-random.js';
import { callIsGrave } from '../integrations/presence-heavy.js';

const SUBJECT_MARGIN = 0.16;
const ONE_STORE_SUBJECT_MARGIN = 0.08;
const CALLS_WITH_ONE = 0.5;

const itemId = (bit: InsideJokeRef): string => `bit:${bit.bit}`;
const asItem = (b: InsideJokeRef): RecallItem => ({
  id: itemId(b),
  text: `${b.bit}. ${b.quote} (${b.when?.join(', ')})`,
});

/** Calls with nothing more to come, whichever persona is speaking, and since when. */
const finished = new Map<string, number>();
const CALL_TTL_MS = 6 * 60 * 60 * 1000;

function finishCall(sessionId: string, now = Date.now()): void {
  for (const [id, at] of finished) if (now - at > CALL_TTL_MS) finished.delete(id);
  finished.set(sessionId, now);
}

export interface SharedBits {
  /** What the recall index holds for these bits: the phrases, by subject, bar any from hard news. */
  items: (bits: readonly InsideJokeRef[]) => RecallItem[];
  /** Every line the caller says, also one that recall has no answer to yet. */
  heard: (text: string) => void;
  /** The limits for the call's other memories: a phrase never takes a fact's place. */
  others: (limits?: MatchLimits) => MatchLimits;
  /** The bits for this turn, which `index` has observed. */
  forTurn: (
    bits: InsideJokeRef[],
    text: string,
    index?: Pick<SemanticIndex, 'matches'>
  ) => InsideJokeRef[];
  /** They went into a note: no more this call. */
  offered: () => void;
}

export function createSharedBits(
  sessionId: string | undefined,
  env: Env = process.env
): SharedBits {
  const oneJoke = flagOn('KEEPSAKE_ARTIFACTS', env); // at most one joke (pickSafeLoreCallback)
  const wordsOn = flagOn('SHARED_WORDS', env);
  const wordsThisCall = wordsOn && seededChance(`shared-words:${sessionId}`, CALLS_WITH_ONE);
  const minMargin = oneStoreVectorsOn(env) ? ONE_STORE_SUBJECT_MARGIN : SUBJECT_MARGIN;
  const call = wordsOn ? sessionId : undefined;
  let done = false;
  const finish = (): void => {
    done = true;
    if (call) finishCall(call);
  };
  const over = (): boolean =>
    done || (!!call && finished.has(call)) || callIsGrave(call, [], { notedOnly: true });
  return {
    items: (bits) =>
      wordsThisCall
        ? bits.filter((b) => isSharedWords(b) && !callIsGrave(undefined, [b.quote])).map(asItem)
        : [],
    heard(text) {
      if (wordsOn && callIsGrave(undefined, [text])) finish();
    },
    others: (limits = MATCH_LIMITS) => ({ ...limits, among: (id) => !id.startsWith('bit:') }),
    forTurn(bits, text, index) {
      if (over()) return [];
      const near = wordsThisCall
        ? index?.matches({ minMargin, nearBest: Infinity, max: Infinity })
        : undefined;
      const margin = (b: InsideJokeRef): number => near?.get(itemId(b)) ?? 0;
      const phrases = bits
        .filter((b) => isSharedWords(b) && margin(b) >= minMargin)
        .sort((a, b) => margin(b) - margin(a));
      if (phrases.length > 0) return phrases.slice(0, 1);
      const jokes = bits.filter((b) => !isSharedWords(b));
      if (!oneJoke) return jokesForTurn(jokes, text);
      const lore = pickSafeLoreCallback(jokes, text);
      return lore ? [lore] : [];
    },
    offered: finish,
  };
}
