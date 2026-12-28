/**
 * Which of Ferni's own sentences tell a story about himself (told-this-call.ts selfStories).
 *
 * By default only SELF_STORY counts. With SELF_STORY_PAST_NARRATION on, first-person past
 * narration counts too ("one time", "years ago", "last winter", "I once", "I'll never forget",
 * "my dad and I drove", "we had this", "I had a neighbor who"), and a clause that points at
 * the caller ("you said", "what you said", "I remember you were"), a hypothetical ("if I"),
 * "back in a second", "when I was asking", or words inside quotes never count. A time marker
 * ("years ago") counts only beside a first-person past subject ("I worked", "we drove"), so
 * "years ago, you said, you lived there" and "years ago, I think you lived there" are the
 * caller's. "If I remember right" is an aside, neither story nor veto.
 *
 * @module agents/personas/self-story
 */

import { flagOn, type Env } from '../../config/env-flag.js';

/** First-person storytelling: "I remember", "my old neighbor", "taught me", "after Tanaka-san passed". */
const SELF_STORY =
  /\b(I remember|I used to|when I was|back when|back in|my old|taught me|reminds me of|I grew up|I lived|I spent|there was this|after [\w-]+ (passed|died))\b/i;

const SEASON = '(?:spring|summer|fall|autumn|winter)';
const PEOPLE = `(?:${[
  'mom|mother|dad|father|grand\\w*|nana|papa|sister|brother|uncle|aunt|cousin',
  'wife|husband|son|daughter|kids?|family|buddy|friend|pal|neighbou?r|roommate',
  'teacher|coach|boss|dog|cat',
].join('|')})`;
const PAST_VERB = `(?:${[
  '\\w+ed|drove|went|got|took|ran|made|saw|sat|ate|built|found|had|rode|swam|sang|flew',
  'left|met|caught|came|stayed|spent|slept|grew|threw|wrote|bought|fell|hid|stole|won|lost',
].join('|')})`;

/** First-person past narration beyond SELF_STORY. */
const PAST_NARRATION = new RegExp(
  [
    `\\bI once\\b`,
    `\\bonce (?:told|taught|showed|gave|took) me\\b`,
    `\\bI'?ll never forget\\b`,
    `\\bnever forgotten\\b`,
    `\\bwe had this\\b`,
    `\\bI had an? (?:\\w+ )?${PEOPLE} (?:who|that|named)\\b`,
    `\\b(?:my|our) (?:\\w+ )?${PEOPLE}\\b.*\\bused to\\b`,
    `\\bmy (?:\\w+ )?${PEOPLE} and I ${PAST_VERB}\\b`,
  ].join('|'),
  'i'
);

/** A time marker: a story only when a clause of his has a first-person past subject. */
const TIME_MARKER = new RegExp(
  [
    `\\bone time\\b`,
    `\\b(?:years|ages|decades) ago\\b`,
    `\\b(?:last|this one|one) ${SEASON}\\b`,
  ].join('|'),
  'i'
);
/** "I worked", "we drove", "my dad was", "my sister and I fixed": not "I think" or "I hope". */
const FIRST_PERSON_PAST = new RegExp(
  `\\b(?:I|we|my (?:\\w+ )?${PEOPLE}(?: and I)?)\\s+(?:${PAST_VERB}|was|were|used to)\\b`,
  'i'
);

/**
 * The caller's words, a hypothetical, or the call itself, not a story of his. "I remember you"
 * points at the caller, but not before "know", "could", "can" or "would" (a generic you).
 */
const NOT_HIS =
  /\b(?:you (?:said|told|mentioned)|what you|I remember you(?! know\b| could\b| can\b| would\b)|if I|back in a (?:sec(?:ond)?|minute|moment|bit)|when I was (?:asking|saying|talking)|when I was (?:thinking|wondering) (?:about (?:you|your)\b|if\b|whether\b|how\b|what\b|why\b))\b/i;

/** "If I remember right": an aside, dropped before the clause is read. */
const ASIDE = /\bif I (?:remember|recall)(?: (?:right|rightly|correctly))?\b/gi;

/** A leading elision ('cause, 'til, 'em, 'round, 'bout) is not an opening quote. */
const ELIDED = '(?!(?:cause|cos|coz|til|em|round|bout)\\b)';

/** Quoted words ("...", '...', curly quotes) are someone's speech, not his narration. */
const QUOTED = new RegExp(
  `"[^"]*"|“[^”]*”|(^|[\\s(])'${ELIDED}[^']+'(?=[\\s.,!?;:)]|$)|(^|[\\s(])‘${ELIDED}[^’]+’(?=[\\s.,!?;:)]|$)`,
  'gi'
);

/** One of Ferni's sentences tells a story about himself. */
export function tellsOwnStory(sentence: string, env: Env = process.env): boolean {
  if (!flagOn('SELF_STORY_PAST_NARRATION', env)) return SELF_STORY.test(sentence);
  const his = sentence
    .replace(QUOTED, (_quote, a = '', b = '') => `${a}${b} `)
    .replace(ASIDE, ' ')
    .split(/[,;:]|\s[-–—]\s/)
    .filter((clause) => !NOT_HIS.test(clause));
  const firstPersonPast = his.some((clause) => FIRST_PERSON_PAST.test(clause));
  return his.some(
    (clause) =>
      SELF_STORY.test(clause) ||
      PAST_NARRATION.test(clause) ||
      (firstPersonPast && TIME_MARKER.test(clause))
  );
}
