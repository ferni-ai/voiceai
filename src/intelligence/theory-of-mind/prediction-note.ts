/**
 * The mind note's prediction line (MIND_NOTE_PREDICTION): when the caller's words match what
 * sets off one of their established patterns, one private line says what they tended to do or
 * need next, so the reply meets it instead of only knowing it.
 *
 * Why a prediction and not a trait: models name a person's state far more often than they use it
 * to predict what the person will do, and a reminder of the state at the moment of reply closes
 * most of that gap (SimpleToM). Worded as a hunch; never said back to them as a label.
 *
 * Pure: note.ts hands in the patterns it already respects, what was forgotten, and which
 * patterns this call has already predicted.
 *
 * @module intelligence/theory-of-mind/prediction-note
 */

import { words } from './topic-words.js';
import type { IsForgotten, Pattern } from './types.js';

/** Words too loose to tie a remark to a trigger on their own ("when it gets close"). */
const LOOSE = new Set([
  ...['close', 'comes', 'gets', 'getting', 'starts', 'feels', 'being', 'right', 'after'],
  ...['other', 'again', 'still', 'something', 'someone', 'people', 'when', 'then', 'what'],
]);
const MIN_WORD = 5;

function triggerWords(when: string): Set<string> {
  return new Set([...words(when)].filter((w) => w.length >= MIN_WORD && !LOOSE.has(w)));
}

/** The pattern this remark looks like a trigger for, if any. */
export function matchingPattern(
  patterns: readonly Pattern[],
  transcript: string,
  forgotten: IsForgotten,
  predicted: ReadonlySet<string>
): (Pattern & { when: string; then: string }) | null {
  const said = words(transcript);
  for (const p of patterns) {
    if (!p.when || !p.then || predicted.has(p.key)) continue;
    if (forgotten(p.when) || forgotten(p.then) || forgotten(p.statement)) continue;
    if ([...triggerWords(p.when)].some((w) => said.has(w))) {
      return { ...p, when: p.when, then: p.then };
    }
  }
  return null;
}

export function predictionLine(p: { when: string; then: string }): string {
  return `This may be one of their moments (${p.when}). Other times like it, they: ${p.then}. Meet that if it fits; never name it.`;
}
