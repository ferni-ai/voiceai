/**
 * Words of their own (SHARED_WORDS): the vivid names a caller and Ferni give things in the
 * caller's life ("cone life" for a dog in a collar). They are kept beside the inside jokes, in
 * summaries.insideJokes, marked by `when`: the words the caller would use when the subject comes
 * up again. Recall matches on those, since out of place a phrase sounds forced (shared-bits.ts).
 *
 * It takes two: a phrase counts only once the caller has said it, whether it was theirs or Ferni's
 * and they used it back. One that only Ferni said sounded forced twice as often (#6344).
 *
 * They are asked for in a call of their own, beside the summary's: inside its prompt the model
 * found none it could use. If the call is late or fails, the summary is as before.
 */
import { flagOn, type Env } from '../../config/env-flag.js';
import type { InsideJokeRef } from '../../types/profile/inside-joke.js';
import { clampMomentWords, momentExpireAt } from '../../utils/shared-moment-retention.js';
import { errorFields } from '../../utils/error-class.js';
import { createLogger } from '../../utils/safe-logger.js';
import { withTimeout } from '../../utils/async.js';
import { lineKey } from './inside-jokes.js';

const log = createLogger({ module: 'SharedWords' });

const MAX_WORDS = 3;
/** "running the same tape" is a phrase; a whole sentence is not. */
const MAX_PHRASE_WORDS = 7;
const MAX_CUES = 10;
const MAX_CUE_CHARS = 24;
/** Under the summary's own 10 s, so waiting for the phrases never costs the summary. */
const WAIT_MS = 6000;
const MAX_TRANSCRIPT_CHARS = 12_000;

type Turns = ReadonlyArray<{ role: 'user' | 'assistant'; content: string }>;

const prompt = (
  transcript: string
): string => `Two people who talk often, USER and ASSISTANT, just had this phone conversation.

CONVERSATION:
${transcript}

Which words from it could the two of them use next time as shorthand, the way old friends do? Keep a vivid or funny name for a habit, place, thing, person, pet or feeling in USER's life (like calling a messy desk "the archive") that USER came up with, or that ASSISTANT came up with and USER then used back. Leave out one only ASSISTANT said. The test: said again next month, it would make USER smile and know at once what is meant. A plain label is not one ("the launch", "week 1", "pottery class", a pet's or person's real name). Leave out common sayings, compliments, anything USER disliked or corrected, and anything about illness, death, abuse, self-harm or a crisis. At most three. Never invent one; an empty list is a fine answer.

Respond with ONLY valid JSON:
{"ourWords": [{"bit": "the phrase, two to six words, exactly as it was said", "quote": "the line it was first said in, copied word for word", "speaker": "user or assistant", "when": ["single", "everyday", "words"]}]}

when: 6 to 10 single words USER would say when the same subject comes up again: the thing itself, its parts, what they do with it. For "the archive": desk, papers, mess, tidy, drawer, office. Never a sentence, and no word that fits any subject.`;

/** The cue words, lower case, short and at most ten; a phrase with none can't be timed. */
function cues(raw: unknown): string[] {
  const words = (Array.isArray(raw) ? raw : [])
    .filter((w): w is string => typeof w === 'string')
    .map(lineKey)
    .filter((w) => w.length > 2 && w.length <= MAX_CUE_CHARS);
  return [...new Set(words)].slice(0, MAX_CUES);
}

/** Whole words only: "one life" is not in "cone life". Both are lineKeys. */
const has = (line: string, words: string): boolean => ` ${line} `.includes(` ${words} `);
/** "that cone life" was used back as "cone life". */
const bare = (phrase: string): string => phrase.replace(/^(?:the|a|an|that|this|my|your|our) /, '');

/** One reported phrase, if it was really said, as it says, and the caller has said it too. */
function readPhrase(item: unknown, turns: Turns): Omit<InsideJokeRef, 'expireAt'> | null {
  const { bit, quote, speaker, when } = (item ?? {}) as Record<string, unknown>;
  if (typeof bit !== 'string' || typeof quote !== 'string') return null;
  if (speaker !== 'user' && speaker !== 'assistant') return null;
  const [phrase, line, subject] = [lineKey(bit), lineKey(quote), cues(when)];
  const said = (by: string, words: string): boolean =>
    turns.some((t) => t.role === by && has(lineKey(t.content), words));
  if (!phrase || phrase.split(' ').length > MAX_PHRASE_WORDS || subject.length === 0) return null;
  if (line.split(' ').length < 3 || !has(line, phrase)) return null;
  if (!said(speaker, line) || !said('user', bare(phrase))) return null;
  // A long line is kept from where its phrase still fits, or not at all.
  let kept = quote.trim();
  while (kept && !has(lineKey(clampMomentWords(kept)), phrase)) kept = kept.replace(/^\S+\s*/, '');
  if (!kept) return null;
  return { bit: clampMomentWords(bit), quote: clampMomentWords(kept), speaker, when: subject };
}

/** The phrases kept from the model's report: at most three, each once. */
function parseSharedWords(raw: unknown, turns: Turns): InsideJokeRef[] {
  const kept = new Map<string, InsideJokeRef>();
  for (const item of Array.isArray(raw) ? (raw as unknown[]) : []) {
    const phrase = readPhrase(item, turns);
    const key = phrase && bare(lineKey(phrase.bit));
    if (!key || kept.has(key) || kept.size >= MAX_WORDS) continue;
    kept.set(key, { ...phrase, expireAt: momentExpireAt().toISOString() });
  }
  return [...kept.values()];
}

/** The call's phrases, from one more question to the summary's model; [] when off, late or failed. */
export async function askSharedWords(
  turns: Turns,
  llmCall: (prompt: string) => Promise<string>,
  { sharedWords }: { sharedWords?: boolean } = {},
  env: Env = process.env
): Promise<InsideJokeRef[]> {
  if (sharedWords === false || !flagOn('SHARED_WORDS', env)) return [];
  const transcript = turns.map((t) => `${t.role.toUpperCase()}: ${t.content}`).join('\n');
  try {
    const asked = llmCall(prompt(transcript.slice(-MAX_TRANSCRIPT_CHARS)));
    const reply = await withTimeout(asked, WAIT_MS, 'Shared words');
    const json = /\{[\s\S]*\}/.exec(reply)?.[0] ?? '{}';
    const { ourWords } = JSON.parse(json) as { ourWords?: unknown };
    const kept = parseSharedWords(ourWords, turns);
    const reported = Array.isArray(ourWords) ? ourWords.length : 0;
    log.info({ reported, kept: kept.length }, 'Shared words read'); // counts, never the words
    return kept;
  } catch (error) {
    log.warn(errorFields(error), 'Shared words not read');
    return [];
  }
}
