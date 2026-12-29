/**
 * How long and how rough one reply is, learned from real friends instead of fixed in a prompt.
 *
 * Blind next-turn test (scripts/voice-eval/next-turn, 2026-10-11): against real friends' next
 * turns, Ferni's replies ran a median 17 words to their 7 and had a filler in 55% of replies to
 * their 26%, mostly mid-reply ("that is, um, wild"), the commonest thing the judge quoted as an AI
 * tell. Real friends' lengths vary widely (a third are four words or fewer, one in ten is over 20)
 * and depend weakly on the moment: longer when they already hold the floor and the talk is lively,
 * shorter after a long turn from the other person. Their roughness rises with length (22% of short
 * turns, 71% of long ones) and short turns are rough at the start ("uh, no"), long ones mid-way.
 *
 * TURN_LENGTH=learned: each reply gets a length drawn from friends' next turns in the same kind of
 * moment (turn-length-table.generated.ts, fitted by scripts/voice-eval/next-turn/fit-turn-length.mjs).
 * TURN_TEXTURE=learned: roughness at friends' rate for a reply that size, in their form; otherwise
 * the reply is said cleanly. Both off by default; a few microseconds per turn.
 *
 * Measured on the same 132 + 50 held-out moments, Gemini judging which reply sounds like a real
 * close friend (2026-10-11; a re-run of prod moved it +1 point [-5, 7]): TURN_LENGTH=learned took
 * Ferni's win rate against the real friend from 11% to 18% (+8 points [2, 13]; held-out 4% to 14%),
 * both levers together +7 [0, 15] (held-out +14). TURN_TEXTURE=learned alone moved nothing the
 * judge saw (-2 [-8, 6]) but brought replies with a filler from 53% to 20% (friends: 14-26%).
 * Ferni still loses most pairs; this narrows the gap, it does not close it.
 *
 * TURN_LENGTH=adaptive: learned, except when the turn needs substance (turn-substance.ts: a real
 * question to him, the reply after a look-up, a specialist asked about their own beat). Friends'
 * next turns are casual talk, so learned gave those moments chit-chat length too: in prod the
 * median reply fell from 124 to 64 characters when learned went on (2026-10-23), and replies read
 * as short and less thoughtful. Such a turn gets enough words to answer (SUBSTANCE), scaled by what
 * was asked; every other turn gets exactly what learned gives, from the same single draw.
 *
 * @module agents/personas/turn-length
 */

import { flagOn } from '../../config/env-flag.js';

import { NEXT_TURN_WORDS, ROUGH_KINDS, ROUGH_SHARE } from './turn-length-table.generated.js';

type Env = Record<string, string | undefined>;

export const lengthAdaptive = (env: Env = process.env): boolean => env.TURN_LENGTH === 'adaptive';
/** Reply length drawn from friends' turns: TURN_LENGTH=learned, or adaptive (learned plus substance). */
export const lengthLearned = (env: Env = process.env): boolean =>
  env.TURN_LENGTH === 'learned' || lengthAdaptive(env);
/**
 * ONE_REPLY_LENGTH=on: the length line above is the only one a casual turn gets, so the actuator's
 * fallback cue (speculative-turn-actuator.ts) names no word count. That cue is its own message after
 * the caller's words and said "12-22 words" whatever length was drawn; dev replies had a median of
 * 18 words with TURN_LENGTH adaptive or off (2026-12-24, 48 calls). The micro-speech cue
 * (HUMAN_MICRO_SPEECH_PROSODY, LIVING_SONIC_TEXTURE) still sets its own length.
 */
export const turnLengthOwnsReply = (env: Env = process.env): boolean =>
  lengthLearned(env) && flagOn('ONE_REPLY_LENGTH', env);
export const textureLearned = (env: Env = process.env): boolean => env.TURN_TEXTURE === 'learned';

/** The turns before this reply that set its length: Ferni's own last reply and the talk's pace. */
export interface RecentTurns {
  ferniLastWords: number;
  /** Mean words per turn over the last six turns, both speakers. */
  energy: number;
}

const countWords = (t: string): number => t.split(/\s+/).filter(Boolean).length;
const bucket = (x: number, edges: number[]): number => edges.filter((e) => x > e).length;

/** RecentTurns from the conversation so far, oldest first, ending with the caller's turn. */
export function recentTurns(turns: Array<{ ferni: boolean; text: string }>): RecentTurns {
  const last6 = turns.slice(-6);
  const energy = last6.reduce((s, t) => s + countWords(t.text), 0) / Math.max(1, last6.length);
  const ferniLast = [...turns].reverse().find((t) => t.ferni);
  return { ferniLastWords: ferniLast ? countWords(ferniLast.text) : 0, energy };
}

/**
 * Words for this reply, drawn from friends' next turns in the same kind of moment. `atLeastMedian`
 * keeps news that matters, or a question about him, from getting a two-word reply.
 */
export function targetWords(
  said: string,
  recent: RecentTurns | undefined,
  rng: () => number,
  atLeastMedian = false
): number {
  const theirs = countWords(said);
  const key = `${bucket(recent?.ferniLastWords ?? 0, [4, 12])}${bucket(theirs, [3, 15])}${bucket(recent?.energy ?? theirs, [6, 12])}`;
  const q = NEXT_TURN_WORDS[key] ?? NEXT_TURN_WORDS['111'];
  const i = Math.floor(rng() * q.length);
  return q[atLeastMedian ? Math.max(i, q.length / 2) : i];
}

/**
 * A real answer, spoken: two to four sentences. The floor grows with the words of the question,
 * not the story before it, so "why?" gets a short real answer and a detailed question a fuller
 * one, never a lecture (offline, sized by the whole turn, a long story ending "remember?" got 60).
 */
export const SUBSTANCE = { min: 25, max: 60 } as const;

/** The words they asked in: the sentences with a question mark, else the whole turn. */
function askedWords(said: string): number {
  const asked = said.split(/(?<=[.!?])\s+/).filter((s) => s.includes('?'));
  return countWords(asked.length ? asked.join(' ') : said);
}

/** Words for a reply that needs substance, from friends' draw for the same moment. */
export function substanceWords(said: string, drawn: number): number {
  return Math.min(SUBSTANCE.max, Math.max(drawn, SUBSTANCE.min + askedWords(said)));
}

/** The length part of the reminder, for a target in words. */
export function lengthLine(target: number): string {
  if (target <= 3) return 'THIS REPLY: a quick spoken reaction of two or three words, then stop.';
  if (target <= 7)
    return `THIS REPLY: just a few words, about ${target}, as a friend would say it.`;
  if (target <= 15) return `THIS REPLY: one sentence, about ${target} words.`;
  if (target <= 30) return `THIS REPLY: a sentence or two, about ${target} words.`;
  return `THIS REPLY: you have something to say here, so say it: a few spoken sentences, about ${target} words.`;
}

/** The length line for a reply that needs substance (substanceWords). */
function substanceLine(target: number): string {
  return `THIS REPLY: they need a real answer here, so give it: what they asked for, said plainly in two to four spoken sentences, about ${target} words. No list, no lecture.`;
}

/** The length line: substance when the turn needs it and the target leaves room, else learned. */
export function lengthLineFor(target: number, substance: boolean): string {
  return substance && target >= SUBSTANCE.min ? substanceLine(target) : lengthLine(target);
}

/** How each kind of roughness is written: commas only (dashes and ellipses are read aloud badly). */
const ROUGH_LINES: Record<string, string> = {
  opener:
    'Begin with the small sound or word people start with before the thought ("uh", "well", "oh"), then a comma.',
  pause:
    'Where you would really stop to find the next words, one "um" or "uh", with a comma either side.',
  restart:
    'Start one thought, then start it over or say the first word twice, joined with a comma ("I, I think", "we were, we went").',
  hedge:
    'If you are not quite sure of something you say, soften it once the way people do ("I mean", "kind of", "you know"); if you are sure, say it plainly.',
};
const CLEAN = 'Say it cleanly this time, with no fillers, hesitations or restarts.';

/**
 * RESTART_VARIED=on (#3071): the one restart example above, "I, I think", was copied on about one
 * reply in ten of a long call. Several shapes, none on "I", leave no single phrase to copy.
 */
const RESTART_EXAMPLES = [
  'we were, we went',
  "it was, it's more like",
  "that's, that's the part",
  'the thing, the real thing is',
  'he said, he kept saying',
];

/** The line for a kind of roughness; a varied restart draws its example only when the flag is on. */
function roughLine(kind: string, rng: () => number, env: Env): string {
  if (kind !== 'restart' || !flagOn('RESTART_VARIED', env)) return ROUGH_LINES[kind];
  const example = RESTART_EXAMPLES[Math.floor(rng() * RESTART_EXAMPLES.length)];
  return `Start one thought, then start it over or say its first word twice, joined with a comma (like "${example}"); never start the restart on "I".`;
}

/** Which kind of roughness, from friends' mix for a reply of this size. */
function roughKind(size: number, r: number): string {
  for (const [kind, p] of Object.entries(ROUGH_KINDS[size])) {
    if (r < p) return kind;
    r -= p;
  }
  return 'restart';
}

/** The roughness for a reply of `target` words: friends' rate for that size, in their form. */
export function textureLine(
  target: number,
  rng: () => number,
  env: Env = process.env
): { line: string; kind: string } {
  const size = bucket(target, [6, 15]);
  if (rng() >= ROUGH_SHARE[size]) return { line: CLEAN, kind: 'clean' };
  const kind = roughKind(size, rng());
  return { line: roughLine(kind, rng, env), kind };
}
