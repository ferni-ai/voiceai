/**
 * CAUGHT_WORDS (off | shadow | on): Ferni catches the caller's colourful
 * words and borrows one back later, the way friends pick up each other's
 * phrases ("bonkers", "a whole saga", "the struggle bus").
 *
 * A word or phrase from COLOURFUL that the caller said in an earlier turn of
 * this call (never the one being answered, so it comes back later, not as an
 * echo), and that Ferni hasn't said himself, rides one reply's turn reminder
 * as an invitation he may decline. Only on a light turn (friend-tease.ts reads
 * that: no careful mood, venting, hard news, low lines or heavy moments; never
 * with crisis guidance), from his fourth reply on, at most OFFERS_PER_CALL
 * times a call, and no more once he has used one. The list keeps to warm,
 * playful words: nothing that would sting said back about the caller ("hot
 * mess", "cringe", "salty").
 *
 * Never a word from a turn that was itself hard (crisis words, hard news,
 * venting, a low line or a heavy moment: friend-tease.ts passes that read).
 * Held for the rest of the call once crisis risk is noted on it, once a guest
 * is on the call (one mic: their words would read as the caller's), or while
 * MINOR_CARE or a crisis read holds the call's memory (memoryHeld).
 *
 * The preemptive and final requests for one reply get the same answer and
 * count once (keyed on the reply, as teaseCue is). Shadow logs CAUGHT_WORDS
 * (the word's place in the list, never the word) when a word would be
 * offered and adds nothing; on adds the note.
 *
 * @module agents/personas/caught-words
 */

import { flagModeOf, type Env } from '../../config/env-flag.js';
// eslint-disable-next-line no-restricted-imports -- ESM NodeNext has no path aliases
import { crisisRiskNoted } from '../../services/safety/index.js';
import { memoryHeld } from '../../utils/minor-care.js';
import { createLogger } from '../../utils/safe-logger.js';
import { guestOnCall } from './room-guests.js';

const log = createLogger({ module: 'CaughtWords' });

/** Warm, playful words and phrases a friend would happily borrow back. */
const COLOURFUL = [
  'bonkers',
  'bananas',
  'nutso',
  'wild',
  'a whole saga',
  'a saga',
  'shenanigans',
  'kerfuffle',
  'hullabaloo',
  'gnarly',
  'epic',
  'legendary',
  'iconic',
  'the struggle bus',
  'adulting',
  'hangry',
  'holy moly',
  'good grief',
  'jeez louise',
  'easy peasy',
  'okie dokie',
  'oh my stars',
  'tickled pink',
  'over the moon',
  'a hoot',
  'a doozy',
  'whammy',
  'bougie',
  'fancy pants',
  'vibes',
  'low-key',
  'no cap',
  'big yikes',
  'yikes',
  'oof',
] as const;

const PATTERNS = new Map<string, RegExp>(
  COLOURFUL.map((word) => {
    const body = word.replace(/[-\s]/g, '[-\\s]');
    return [word, new RegExp(`(^|[^a-z'])${body}($|[^a-z'])`, 'i')];
  })
);

/** Ferni's replies before the first offer: he knows the call a little first. */
const MIN_REPLIES = 3;
const OFFERS_PER_CALL = 2;

export interface CaughtTurn {
  /** The caller's turns this call, oldest first; the last is the one being answered. */
  callerTurns: readonly string[];
  /** Ferni's replies this call, oldest first. */
  replies: readonly string[];
  /** Nothing hard in this turn (friend-tease.ts) and no crisis guidance. */
  light: boolean;
  /** The call's session id, for the call-wide holds. */
  sessionId?: string;
  /** Whether one caller line was itself hard; its words are never caught. */
  hardLine: (said: string) => boolean;
}

interface CallState {
  offers: number;
  offered: Set<string>;
  /** A call-wide hold was seen: no more catches this call. */
  held: boolean;
  last?: { reply: number; word: string | null };
}

const calls = new WeakMap<object, CallState>();

/** The first COLOURFUL word in `text`, or null. */
function colourfulIn(text: string): string | null {
  for (const [word, pattern] of PATTERNS) if (pattern.test(text)) return word;
  return null;
}

function says(text: string, word: string): boolean {
  return PATTERNS.get(word)?.test(text) ?? false;
}

/** Crisis risk noted, a guest on the call, or the call's memory held. */
function callHeld(sessionId: string | undefined, env: Env): boolean {
  if (!sessionId) return false;
  return crisisRiskNoted(sessionId) || guestOnCall(sessionId, env) || memoryHeld(sessionId, env);
}

function pick(state: CallState, turn: CaughtTurn): string | null {
  if (
    state.held ||
    !turn.light ||
    turn.replies.length < MIN_REPLIES ||
    state.offers >= OFFERS_PER_CALL
  ) {
    return null;
  }
  const his = turn.replies.join(' ');
  // Once he has borrowed one, that's the call's catch.
  if ([...state.offered].some((word) => says(his, word))) return null;
  const now = turn.callerTurns.at(-1) ?? '';
  for (const said of turn.callerTurns.slice(0, -1).reverse()) {
    if (turn.hardLine(said)) continue;
    const word = colourfulIn(said);
    if (!word || state.offered.has(word) || says(now, word)) continue;
    if (says(his, word)) continue; // he already says it himself
    return word;
  }
  return null;
}

/** The invitation for this reply, or ''. Shadow only logs. */
export function caughtWordNote(call: object, turn: CaughtTurn, env: Env = process.env): string {
  const mode = flagModeOf('CAUGHT_WORDS', env);
  if (mode === 'off') return '';
  let state = calls.get(call);
  if (!state) {
    state = { offers: 0, offered: new Set(), held: false };
    calls.set(call, state);
  }
  if (callHeld(turn.sessionId, env)) state.held = true;
  const reply = turn.replies.length;
  if (state.last?.reply !== reply) {
    const word = pick(state, turn);
    state.last = { reply, word };
    if (word) {
      state.offers += 1;
      state.offered.add(word);
      log.info({ mode, listIndex: COLOURFUL.indexOf(word as never), reply }, 'CAUGHT_WORDS');
    }
  }
  if (state.held) return '';
  const { word } = state.last;
  if (!word || mode === 'shadow') return '';
  return `Earlier they said "${word}". If it fits naturally, borrow it back once in this reply, playfully, the way friends catch each other's words; don't point out that you're borrowing it. If it doesn't fit, leave it.`;
}
