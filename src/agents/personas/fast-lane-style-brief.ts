/**
 * The part of the style note a compacted casual turn keeps
 * (`FAST_LANE_KEEP_STYLE`, off by default; only matters with
 * `FAST_LANE_COMPACT_REMINDER=on`).
 *
 * The style note (turn-shape.ts) is about 2,500 characters, so the compact
 * reminder's 240-character limit dropped all of it: friend-not-therapist, build
 * only on what they said, this reply's length and its question line. On dev that
 * was 194 of 260 turns (2026-12-24). This keeps those few sentences, word for
 * word, and nothing else from the note.
 *
 * @module agents/personas/fast-lane-style-brief
 */
import { flagOn, type Env } from '../../config/env-flag.js';
import { ONLY_WHAT_THEY_TOLD, QUESTION_LINE } from './turn-shape.js';

/** Sentences worth their tokens on a casual turn, in the order they are sent: length goes last. */
const KEPT_SENTENCES: readonly RegExp[] = [
  /Talk like a close friend[^.]*\./,
  /Anything that matters to them[^.]*\./,
  /Most replies are [^.]*\./,
  /You may ask one question[^.]*\./,
  /They're telling you something: [^.]*\./,
  /THIS REPLY: [^.]*\./,
];

const NO_QUESTION_LINES: readonly string[] = [
  QUESTION_LINE.none,
  QUESTION_LINE.noneOnThem,
  QUESTION_LINE.noneUnlessOwn,
  QUESTION_LINE.stays,
];

export function fastLaneKeepStyleOn(env: Env = process.env): boolean {
  return flagOn('FAST_LANE_KEEP_STYLE', env);
}

/** The style note cut to its essentials, or null when `note` isn't the style note. */
export function styleBrief(note: string): string | null {
  const onlyTold = ONLY_WHAT_THEY_TOLD.trim();
  if (!note.includes(onlyTold)) return null;
  const sentences = KEPT_SENTENCES.map((re) => note.match(re)?.[0]).filter(
    (s): s is string => s !== undefined
  );
  const noQuestion = NO_QUESTION_LINES.find((line) => note.includes(line));
  return [onlyTold, ...sentences, noQuestion].filter(Boolean).join(' ');
}
