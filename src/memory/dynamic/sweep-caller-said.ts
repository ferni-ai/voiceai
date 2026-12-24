/**
 * Whose words a swept fact is made of (FACT_SWEEP_CALLER_SAID, #6216).
 *
 * The after-call sweep reads the AI friend's lines so it can tell who owns what
 * (fact-subject.ts), and so it can take the friend's guess for the caller's fact: "did you
 * forget you're a vegetarian?" became "diet = vegetarian", though the caller never said it.
 * Neither a prompt rule nor asking the model to quote the caller stopped that one, so the check
 * is here, in code, after the model.
 *
 * A fact is a guess when its words came only from the friend: its value (or its name, or its
 * key when the value says nothing) holds a word from the friend's lines and none the caller
 * said. A word is the caller's when they said it anywhere on the call or said yes to the line it is
 * in. A name is also fine when it is stored already, or when the caller answers about the person
 * the friend named ("How's Imogen?" / "She got engaged!"), unless they had just named someone
 * themselves: then the friend's name may be a slip. Words neither of them said are
 * the model's own label ("puppy" stored as "species = dog") and don't count against a fact.
 *
 * Known gap: a word the caller used only in a question counts as said.
 *
 * @module memory/dynamic/sweep-caller-said
 */
import { sameWord } from '../caller-assertions.js';
import { numbersIn, spelledAsDigits } from '../domain/spelled-numbers.js';
import { contentWords } from '../recall/session-recall.js';
import type { CallLine } from './fact-subject.js';

interface NamedFact {
  readonly entityName: string;
  readonly key: string;
  readonly value: string;
}

/** "User" is the sweep's name for the caller: it is nobody's word. */
const CALLER_NAMES: ReadonlySet<string> = new Set(['user', 'caller', 'speaker']);

const wordsOf = (text: string): string[] => {
  const said = spelledAsDigits(text);
  return [...contentWords(said), ...numbersIn(said)].filter((w) => !CALLER_NAMES.has(w));
};
const isIn = (word: string, list: readonly string[]): boolean =>
  list.some((w) => sameWord(w, word));

const FILLER = '(?:(?:oh|um+|uh|well|ha(?:ha)?)[ ,.]+)*';
const YES =
  "(?:yes|yeah|yep|yup|mm-?hm+|mhm|uh-huh|right|correct|exactly|true|sure|definitely|absolutely|that's (?:right|it|me|the one|true)|(?:i|he|she|it|we|they) (?:do|does|did|am|is|are|was|were|have|has))";
const AGREES = new RegExp(`^${FILLER}${YES}\\b`, 'i');
/** "Yeah, no", "right, anyway": a yes-word that doesn't agree. */
const TAKES_IT_BACK = /\b(?:no|not|nope|never|but|anyway|\w+n't)\b/i;
const MAX_YES_WORDS = 8;

/** A short yes to the line before: "Yep.", "Yeah, six years now." Not "Huh.", nor a question. */
export function agrees(line: string): boolean {
  const text = line.trim().replace(/’/g, "'");
  return (
    AGREES.test(text) &&
    !text.endsWith('?') &&
    !TAKES_IT_BACK.test(text) &&
    text.split(/\s+/).length <= MAX_YES_WORDS
  );
}

/** The words written as names in a line, not the one that opens a sentence. */
const namesIn = (text: string): string[] =>
  wordsOf((text.match(/(?<=[\p{Ll},] )\p{Lu}[\p{L}'’-]+/gu) ?? []).join(' '));

const ABOUT_THEM = /\b(?:he|she|they|him|her|his|them|their)\b/i;
const YOU_MEAN = /\b(?:you mean|i said|it's|name is)\b/i;
/** Capitalised, but nobody's name. */
const DAY_OR_MONTH =
  /^(?:(?:mon|tues|wednes|thurs|fri|satur|sun)day|january|february|march|april|may|june|july|august|september|october|november|december)$/;

/** The caller answers about the person the friend's line `i` named, having named nobody just before. */
function answersAbout(call: readonly CallLine[], i: number, reply: string): boolean {
  if (!ABOUT_THEM.test(reply) || TAKES_IT_BACK.test(reply) || YOU_MEAN.test(reply)) return false;
  const before = call.slice(0, i).filter((l) => l.speaker === 'caller');
  return before.slice(-2).every((l) => namesIn(l.text).every((name) => DAY_OR_MONTH.test(name)));
}

/**
 * Which of the call's lines are the caller's and say something: two words or more, or one word
 * that answers a question ("Any allergies?" / "Cashews."), which the sweep otherwise skips.
 */
export function callerLinesWithAnswers(call: readonly CallLine[]): number[] {
  return call.flatMap((line, i) => {
    if (line.speaker !== 'caller') return [];
    const words = line.text.trim().split(/\s+/).filter(Boolean).length;
    const before = call[i - 1];
    const answers = before?.speaker === 'persona' && before.text.trim().endsWith('?');
    return words >= 2 || (words === 1 && answers) ? [i] : [];
  });
}

/**
 * True for a fact the call shows to be the friend's guess, not something the caller said or
 * agreed to. `storedNames`: names already in the caller's facts, which the friend may well say.
 */
export function friendGuess(
  call: readonly CallLine[],
  storedNames: readonly string[]
): (fact: NamedFact) => boolean {
  const callers: string[] = [];
  const friends: string[] = [];
  const names = storedNames.flatMap(wordsOf);
  call.forEach((line, i) => {
    const reply = call.slice(i + 1).find((l) => l.speaker === 'caller');
    const theirs = line.speaker === 'caller' || (reply !== undefined && agrees(reply.text));
    (theirs ? callers : friends).push(...wordsOf(line.text));
    if (!theirs && reply && answersAbout(call, i, reply.text)) names.push(...namesIn(line.text));
  });
  /** Holds a word of the friend's and none of `own`. */
  const guessed = (text: string, own: readonly string[]): boolean => {
    const words = wordsOf(text);
    return !words.some((w) => isIn(w, own)) && words.some((w) => isIn(w, friends));
  };
  const says = (text: string): boolean =>
    wordsOf(text).some((w) => isIn(w, callers) || isIn(w, friends));
  return (fact) =>
    guessed(fact.entityName, [...callers, ...names]) ||
    guessed(fact.value, callers) ||
    (!says(fact.value) && guessed(fact.key, callers));
}
