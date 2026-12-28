/**
 * Text Ferni stored about the caller, worded for the caller to read.
 *
 * The after-call summarizer calls the caller USER, by design
 * (src/memory/caller-assertions.ts SPEAKER_RULE), so stored summaries,
 * topics and promises read "USER asked whether the trip was planned" or
 * "Ask how the USER's garden is doing". Shown as they are, the caller sees the
 * word USER. This turns it into "you" and "your". Only the upper-case token
 * changes: an ordinary "user" in the caller's own words stays.
 *
 * The summarizer also writes every date as 2026-12-27, so a stored line stays true later.
 * It is shown as a person would write it: "December 27", with the year when it isn't this one.
 *
 * @module utils/caller-facing-text
 */

const POSSESSIVE = /\b(?:the\s+)?USER['’]s\b/g;
/** USER and the word after it, so its verb can agree with "you". */
const SUBJECT_AND_NEXT = /\b(?:the\s+)?USER\b(\s+[A-Za-z'’]+)?/g;

const IRREGULAR: Readonly<Record<string, string>> = {
  is: 'are',
  was: 'were',
  has: 'have',
  does: 'do',
  "isn't": "aren't",
  "wasn't": "weren't",
  "hasn't": "haven't",
  "doesn't": "don't",
};

/**
 * Third-person verbs the summarizer writes after USER, and their "you" form.
 * Only these change: a word outside the list ("status", "always") stays as it is.
 */
const VERBS = new Set(
  (
    'asks believes cares enjoys expects feels finds gets goes hates hopes keeps knows likes ' +
    'lives loves makes means mentions misses needs plans prefers remembers says seems shares ' +
    'struggles takes thinks tries uses wants watches wishes works worries'
  ).split(' ')
);

/** "USER wants" -> "you want": the verb after USER agrees with you. */
function agreeWithYou(word: string): string {
  const lower = word.toLowerCase().replace('’', "'");
  if (IRREGULAR[lower]) return IRREGULAR[lower];
  if (!VERBS.has(lower)) return word;
  if (lower.endsWith('ies')) return word.slice(0, -3) + 'y';
  if (/(?:sh|ch|x|ss|o)es$/.test(lower)) return word.slice(0, -2);
  return word.slice(0, -1);
}

/** Starts of sentences: the text's start, or after . ! ? and a space. */
const SENTENCE_START = /(^|[.!?]\s+)(you|your)\b/g;

/** A stored calendar date on its own: not part of a longer number, a time or a range. */
const STORED_DATE = /(?<![\d-])(\d{4})-(\d{2})-(\d{2})(?![\dT-])/g;

/** "2026-12-27" -> "December 27" in the app's language (i18n sets it on the page). An impossible date stays as it is. */
function readableDates(text: string, now: Date): string {
  return text.replace(STORED_DATE, (stored: string, y: string, m: string, d: string) => {
    const day = new Date(Number(y), Number(m) - 1, Number(d));
    if (day.getMonth() !== Number(m) - 1 || day.getDate() !== Number(d)) return stored;
    return day.toLocaleDateString(document.documentElement.lang || 'en-US', {
      month: 'long',
      day: 'numeric',
      ...(day.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' }),
    });
  });
}

export function callerFacing(text: string, now = new Date()): string {
  const dated = readableDates(text, now);
  if (!dated.includes('USER')) return dated;
  return dated
    .replace(POSSESSIVE, 'your')
    .replace(SUBJECT_AND_NEXT, (_m, next?: string) => {
      if (!next) return 'you';
      const space = next.slice(0, next.length - next.trimStart().length);
      return `you${space}${agreeWithYou(next.trimStart())}`;
    })
    .replace(
      SENTENCE_START,
      (_m, lead: string, word: string) => lead + word.charAt(0).toUpperCase() + word.slice(1)
    );
}
