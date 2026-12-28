/**
 * What a turn may recall (RECALL_ASKED, off by default).
 *
 * Recall by meaning is cut hard, so small talk doesn't pull memories in: a fact must stand
 * well clear of the rest, and a turn gets at most four, two about any one person. That is
 * wrong for "where do I buy my yarn?", which has an answer on file and wants it.
 *
 * So when the caller asks about their own life, the nearest facts are given as they rank. Any
 * other turn keeps the cuts. Whole words only; no model call, so a reply never waits.
 *
 * @module memory/recall/asked-recall
 */
import { flagOn, type Env } from '../../config/env-flag.js';
import { RECALL_TOKENS_PER_TURN, type MatchLimits } from './semantic-recall.js';

export interface TurnLimits {
  /** Facts a turn may recall, and how many of them about one person. */
  facts: number;
  perEntity: number;
  /** Remembered text a turn may carry, in tokens. */
  tokens: number;
  /** The cuts on a match by meaning; undefined: semantic-recall.ts's own. */
  match?: MatchLimits;
}

/**
 * Interim transcripts arrive many times a turn; without a turn budget each one pulls in more
 * facts about the same thing. And one person or thing can't take the whole turn.
 */
const USUAL: TurnLimits = { facts: 4, perEntity: 2, tokens: RECALL_TOKENS_PER_TURN };
const ASKED: TurnLimits = {
  facts: 8,
  perEntity: 8,
  tokens: 2 * RECALL_TOKENS_PER_TURN,
  match: { minMargin: 0, nearBest: Infinity, max: 8 },
};

/** Asking whether he remembers, or whether they told him. */
const REMEMBER =
  /\b(?:do|don't|can|did) you (?:even |still |ever )?(?:remember|recall|know)\b.*\b(?:i|i'm|i've|me|my|mine|we|our|us)\b|\b(?:remember|recall) (?:what|who|when|where|which|how|the name)\b|\b(?:did|have|haven't|didn't) i (?:ever |already |not )?(?:tell|told|mention|mentioned|say|said)\b/i;
/** A question, by its first words (speech often comes without a question mark). */
const QUESTION =
  /(?:^|[.!?,]\s*|\b(?:so|and|but|hey|ok|okay|wait|um|uh|well|ferni|now|remind me|tell me)\s+)(?:what(?:'s|s)?|who(?:'s|s|se)?|when(?:'s|s)?|where(?:'s|s)?|which|how(?:'s| many| much| old| long| often| did| do)|am i|do i|did i|have i|was i|is my|are my|does my|did my|was my|were my)\b/i;
const THEIRS = /\b(?:i|i'm|i've|i'd|me|my|mine|myself|we|we're|we've|our|ours|us)\b/i;
/** Wants advice, help or an action, not a memory. */
const NOT_A_MEMORY =
  /\b(?:should|could|would|can|may|might|shall|will) (?:i|we|you)\b|\bdo you (?:think|want|mind|have)\b|\b(?:how|what) (?:do|can) (?:i|we) (?:do|say|get|make|fix|stop|start|deal|handle|tell)\b|\b(?:tell|give|show|help|let|excuse|remind) me\b(?! (?:what|who|when|where|which)(?: was|'s| is)? (?:i|my|we|our)\b)/i;

/** True when the caller asks something about their own life that a memory would answer. */
export function asksAboutTheirLife(text: string): boolean {
  if (REMEMBER.test(text)) return true;
  return QUESTION.test(text) && THEIRS.test(text) && !NOT_A_MEMORY.test(text);
}

/** "What sport did I play?", "who's my dentist", "do you remember what I drive". */
const THEIR_OWN =
  /\b(?:did|didn't|do|don't|am|was|have|haven't|had) i\b|\b(?:is|are|was|were|does|did|name of) my\b|(?:'s|\b(?:what|who|where|when)s) my\b|\b(?:remember|recall|know|remind me|tell me)\b.*\b(?:what|which|who|whose|where|when|how)\b.*\b(?:i|i'm|i've|my)\b/i;
const GUESS =
  /^(?:(?!i\b)\w+[, ]+){0,3}guess\b.*\b(?:what|which|who|where|when|how)\b.*\b(?:i|i'm|my)\b/i;
/** Asks for advice given before, not for a fact about them. */
const WHAT_THEY_NEED = /\b(?:i (?:should|could|need|have to)|do i (?:need|have to))\b/i;

/**
 * True when the caller asks what is true of them, which only they can have told ("what sport did
 * I play?"). "What was that book for my trip?" is about their life too, but not that.
 */
export function asksWhatTheyTold(text: string): boolean {
  const said = text.trim().replace(/’/g, "'");
  if (WHAT_THEY_NEED.test(said)) return false;
  return GUESS.test(said) || (asksAboutTheirLife(said) && THEIR_OWN.test(said));
}

/** What this turn may recall. */
export function turnLimits(text: string, env: Env = process.env): TurnLimits {
  return flagOn('RECALL_ASKED', env) && asksAboutTheirLife(text) ? ASKED : USUAL;
}
