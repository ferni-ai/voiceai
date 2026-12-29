/**
 * The last-call summary's fallback: what the caller said, never their filler.
 *
 * Prod 2026-10-17: the after-call LLM summary often kept no key points once #1469
 * required every word of one to be the caller's. The background summarizer then
 * wrote its fallback, the caller's last three lines, over the profile, and the next
 * call opened on "Last time: Discussed: Yep; Just checking you out". Backchannels,
 * greetings and test lines say nothing about a call, so they are dropped here. A call
 * with nothing else gets no quote summary at all ('').
 *
 * @module services/memory/call-summary-fallback
 */
import { flagOn } from '../../config/env-flag.js';
import { FERNI_HEARD_AS, TEAM_FIRST_NAMES } from '../../utils/teammate-talk.js';

/** A turn of any shape that carries a speaker and their words. */
export interface SpokenLine {
  role: string;
  content: string;
}

/** Words that never carry what a call was about on their own. */
const FILLER_WORDS = new Set(
  (
    'yep yeah yes yup ya yah ok okay k mm mmm mhm mhmm mmhm mmhmm hmm hmmm hm um umm uh uhh huh uhhuh ' +
    'ah oh sure right alright cool nice great good fine thanks thank you bye goodbye hi ' +
    'hello hey there no nope nah so well just'
  ).split(' ')
);

/** Lines callers say to poke at the app, not to tell Ferni anything. */
const FILLER_PHRASES = [
  'just checking you out',
  'checking you out',
  'just checking',
  'just testing',
  'testing',
  'test',
  'can you hear me',
  'are you there',
  'never mind',
  'nevermind',
];

/** True when a caller's line is only backchannel, greeting or test talk ("Yep", "Mm-hmm."). */
export function isFillerLine(line: string): boolean {
  let text = ` ${line
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, '')
    .replace(/\s+/g, ' ')
    .trim()} `;
  for (const phrase of FILLER_PHRASES) text = text.split(` ${phrase} `).join(' ');
  return text
    .split(' ')
    .filter(Boolean)
    .every((word) => FILLER_WORDS.has(word));
}

/** Hesitations taken out of a quoted line. */
const HESITATION = /(?:^|\s|,)\s*(?:uh+|um+|er+m?|hmm+|you know|i mean)\b[,.]?/gi;
/** A sign-off or reply to Ferni, not a topic ("sounds good", "see you"). */
const SIGN_OFF =
  /\b(?:catch you later|talk (?:to you )?(?:later|soon)|see you|sounds good|all right|alright|bye|good night|have a good)\b/i;
/** A question, or a line said to Ferni about Ferni ("I figured you would ring"). */
const TO_FERNI =
  /\?|^\s*(?:(?:no|yes|so|well)[,.]?\s+)?(?:what|how|why|who|where|when|are you|did you|can you|do you|can i|could i|could you)\b|\byou(?:r|'re|'ll)?\b/i;
/** A line that names Ferni or a teammate is said to them, not about the caller's life. */
const TEAM = new RegExp(`\\b(?:${[...TEAM_FIRST_NAMES, ...FERNI_HEARD_AS].join('|')})\\b`, 'i');
/** An ask of Ferni ("transfer me to Maya", "play some jazz"). */
const ASK =
  /^(?:(?:no|yes|yeah|okay|ok|well|hey|so|funny)[,.]?\s+)*(?:transfer|play|call|give|check|tell|put|add|pause|turn|look|find|go ahead|let me|let's|why don't)\b/i;
/** Lines that say nothing on their own, however they are worded (the whole line). */
const EMPTY =
  /^(?:i don'?t know|(?:it'?s |i'?m |going |doing )?(?:pretty |really )?(?:good|well|fine|okay)|it'?s a good question|that'?s interesting|that would be great)[.!]?$/i;
/** Words a cut-off line ends on ("We are painting the"): taken off the end. */
const DANGLING =
  /(?:\s+(?:the|a|an|or|and|to|for|at|of|with|it|can|but|so|my|your|their|our|i|we|they're|like))+[.,]?$/i;
/** Fewer words than this says nothing about the call. */
const MIN_WORDS = 4;

/** "I I I think" → "I think", "they're a they're a" → "they're a". */
const unstutter = (text: string): string =>
  text.replace(/\b([\w']+(?:\s+[\w']+)?)(?:\s+\1\b)+/gi, '$1');

/**
 * CALL_SUMMARY_FALLBACK_CLEAN (off by default): the line as it may be quoted, or null.
 * Without it "When we've talked" shows lines like "Discussed: Who; I figured you would ring".
 * A line is quoted only when it says something on its own: no question, sign-off, ask of
 * Ferni or line to a teammate, and four words or more once hesitations, stutters and a
 * trailing "the" or "and" are taken out.
 */
function quotableLine(line: string): string | null {
  const text = unstutter(line.replace(HESITATION, ' '))
    .replace(/\s+/g, ' ')
    .replace(/^[\s,]+/, '')
    .trim();
  if (isFillerLine(text) || SIGN_OFF.test(text) || TO_FERNI.test(text)) return null;
  if (TEAM.test(text) || ASK.test(text) || EMPTY.test(text)) return null;
  const trimmed = text.replace(DANGLING, '').replace(/\b([^.!?]+)[.!?]\s+\1\b[.!?]?/gi, '$1');
  // "This is lovely. This is lovely" said once; it opens a sentence after "Um," is gone
  const whole = trimmed.replace(/^\p{Ll}/u, (c) => c.toUpperCase());
  return whole.split(' ').filter((w) => /\p{L}/u.test(w)).length >= MIN_WORDS ? whole : null;
}

/**
 * A long line up to where its last sentence ends, or null when no sentence ends in time: a
 * line cut mid-sentence ("quarterly budget repor") is not quoted. A stored "Discussed:" part
 * was cut at 50 or 60 characters, so cleanup reads it the same way.
 */
function wholeSentences(text: string, maxChars: number): string | null {
  if (text.length <= maxChars) return text;
  const cut = text.slice(0, maxChars);
  const end = cut.search(/[.!?][^.!?]*$/);
  return end > 0 ? cut.slice(0, end + 1) : null;
}

function quoteOf(line: string, maxChars: number): string | null {
  const whole = wholeSentences(line, maxChars);
  return whole === null ? null : quotableLine(whole);
}

function quotedLines(turns: readonly SpokenLine[], maxChars: number): string[] {
  const theirs = turns.filter((t) => t.role === 'user').map((t) => t.content);
  if (!flagOn('CALL_SUMMARY_FALLBACK_CLEAN')) return theirs.filter((l) => !isFillerLine(l));
  const quoted = theirs.map((l) => quoteOf(l, maxChars)).filter((l): l is string => l !== null);
  return [...new Set(quoted)];
}
/**
 * "Discussed: …" from the caller's last three lines that say something, or '' when
 * every line was filler. Only for when no LLM summary exists.
 */
export function fallbackCallSummary(turns: readonly SpokenLine[], maxChars = 60): string {
  const said = quotedLines(turns, maxChars).map((content) => ({ content }));
  if (said.length === 0) return '';
  const clean = flagOn('CALL_SUMMARY_FALLBACK_CLEAN');
  const topics = said
    .slice(-3)
    .map((t) => (clean ? t.content : t.content.slice(0, maxChars)).replace(/[.!?]+$/, '').trim());
  return `Discussed: ${topics.join('; ')}`;
}
