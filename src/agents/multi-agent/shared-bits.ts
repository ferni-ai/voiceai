/**
 * When a shared bit comes back on a call: once at most, on a turn that touches it.
 *
 * An inside joke waits for words from its line (INSIDE_JOKES). A phrase of their own
 * (SHARED_WORDS) waits for its subject, by meaning: the recall index holds each phrase with its
 * line and the words of its subject. Over a caller's other memories 0.16 fired on 25 of 36 turns
 * about the subject, 0 of 36 on other small news and 1.3% of 2,520 pairs with another phrase
 * (#6344); recall's own 0.1 fired on 9% of those pairs. The one store's search model spreads
 * less, so its margin is 0.08: 28 of 36, 0 of 36 and 1%.
 *
 * With SHARED_WORDS on nothing comes back once the caller has said something hard, and a phrase
 * comes back on about half the calls it could: every time would be one more stock line. Both are
 * kept per call and not per persona, so a handoff does not start them again.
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
import { crisisRiskNoted } from '../../services/safety/index.js';
import type { InsideJokeRef } from '../../types/profile/inside-joke.js';
import { seededChance } from '../../utils/seeded-random.js';
import { callIsGrave } from '../integrations/presence-heavy.js';

const SUBJECT_MARGIN = 0.16;
const ONE_STORE_SUBJECT_MARGIN = 0.08;
const CALLS_WITH_ONE = 0.5;

const itemId = (bit: InsideJokeRef): string => `bit:${bit.bit}`;
const isBit = (id: string): boolean => id.startsWith('bit:');

/** What the call has had so far. */
interface CallState {
  at: number;
  hard: boolean;
  done: boolean;
}
const calls = new Map<string, CallState>();
const CALL_TTL_MS = 6 * 60 * 60 * 1000;

/** This call's state, whichever persona is speaking; calls not seen for 6 hours are dropped. */
function stateOf(sessionId: string, now = Date.now()): CallState {
  for (const [id, seen] of calls) if (now - seen.at > CALL_TTL_MS) calls.delete(id);
  const state = calls.get(sessionId) ?? { at: now, hard: false, done: false };
  state.at = now;
  calls.set(sessionId, state);
  return state;
}

export interface SharedBits {
  /** What the recall index holds for these bits: the phrases, by their subject. */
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
  const state = wordsOn && sessionId ? stateOf(sessionId) : { at: 0, hard: false, done: false };
  return {
    items: (bits) =>
      wordsThisCall
        ? bits.filter(isSharedWords).map((b) => ({
            id: itemId(b),
            text: `${b.bit}. ${b.quote} (${b.when.join(', ')})`,
          }))
        : [],
    heard(text) {
      if (wordsOn && callIsGrave(undefined, [text])) state.hard = true;
    },
    others: (limits = MATCH_LIMITS) => ({ ...limits, among: (id) => !isBit(id) }),
    forTurn(bits, text, index) {
      // Noted risk only: this turn's own crisis read is still out, and most come back clear.
      const crisis = wordsOn && sessionId !== undefined && crisisRiskNoted(sessionId);
      if (state.done || state.hard || crisis) return [];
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
    offered: () => {
      state.done = true;
    },
  };
}
