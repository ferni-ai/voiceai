/**
 * Which sentences of a reply say something about the caller's past or life, and
 * whether what they say can be found in what Ferni was given: the call so far, the
 * recall notes and instructions, and tool results. memory-claim-guard.ts reads these.
 *
 * Nightly sweep, Dec 2026 (#4580): the judge found invented history on 2 to 4 calls
 * a night, mostly on the memory quiz ("How did my move to Seattle go?" when no move
 * to Seattle was ever said) and on return calls ("you told me your sister ..." with
 * no sister on record). Move 2 of the Dec 28 frontier list: a memory Ferni can't
 * point to becomes a question, never a statement.
 *
 * Two kinds of sentence:
 * - cited: Ferni says the caller told him ("you told me", "you mentioned", "last
 *   time you said", "I remember you ..."). It stands when its specifics (names,
 *   places, numbers, months, days) are all in the record. With none it always stands:
 *   "you said work has been crazy" is listening back, not a memory to check.
 * - answer: the caller just asked Ferni to recall their own life ("where does my mom
 *   live?", "how did my move go?") and a statement about them ("your ...", "you moved")
 *   carries specifics. Each specific must be in the record without counting the
 *   question itself, so a question can't ground its own answer ("Seattle" in "how did
 *   my move to Seattle go?"). Advice and comfort ("what should I get my mom?") are
 *   never answers. Teammate names, holidays, all-caps and "Q3"-style tokens are never
 *   specifics.
 * Ferni's own earlier replies never ground a claim: a memory he invented once stays
 * invented when he repeats it.
 *
 * Matching is by whole words, case-insensitive; small numbers match their word.
 *
 * @module agents/personas/memory-claims
 */
import { NO_NEW_WORDS_NOTE } from '../multi-agent/turn-context-header.js';
import { plain, spokenOf, type Item } from './spoken-words.js';
import { TEAM_FIRST_NAMES } from './team-first-names.js';

type MemoryClaimKind = 'cited' | 'answer';

export interface MemoryClaim {
  kind: MemoryClaimKind;
  /** Names, places, numbers, months and days in the sentence, lower-cased. */
  specifics: string[];
  /** For a cited claim: what the caller is said to have said, in their terms ("your sister moved"). */
  said?: string;
  /** For a cited claim: "mention" when Ferni said they mentioned or brought it up, else "tell". */
  verb?: 'tell' | 'mention';
}

/** What the reply can be checked against: everything but Ferni's own words, with and without the latest ask. */
export interface Grounding {
  all: string;
  beforeAsk: string;
}

/** "You told me ...", "you mentioned that ...", "last time you said ...": group 1 is what they said. */
const CITED_SAID =
  /\b(?:(?:last time|the other day|before),?\s+)?(?:you|you've|you have|you'd)\s+(?:told me|mentioned|said|shared|brought up)(?:\s+(?:that|how)\b(?!'))?[,\s]*(.*)$/i;

/** "I remember you ...", "I remember your ...": group 1 is you/your, group 2 a "said", group 3 the rest. */
const CITED_REMEMBER =
  /\bi remember(?: that)?\s+(you|your)\b\s*((?:said|saying|told me|telling me|mentioned|mentioning)(?:\s+that\b(?!'))?[,\s]*)?(.*)$/i;

/** Agreeing with what was just said ("like you said", "as you mentioned"), not a memory. */
const AGREEING =
  /\b(?:like|as) you (?:said|mentioned|put it)\b|\byou said it(?: yourself)?(?=\s*(?:[,.!;]|$))/i;

/**
 * A statement about the caller: their things ("your mom"), or what they are or did
 * ("you're", "you moved"). Advice ("you could", "you should") is not about them.
 */
const ABOUT_THEM =
  /\byour\b|\byou(?:'re|'ve|'d| are| were| have| had| moved| went| did| got| started| love| loved| hate| hated| live| lived| work| worked)\b/i;

/**
 * The caller asked Ferni to recall something of theirs: "how did my move go?", "when
 * is my class?", "where does my mom live?", "do you remember ...?". Only then is a
 * statement about them an answer from memory. "What should I get my mom?", "Is my rent
 * too high?" and "Am I a bad son?" ask for advice or comfort, not recall.
 */
const RECALL_ASK =
  /\b(?:did i|have i|was i|how (?:did|was|is) my|how's my|(?:when|where|what|who|which)(?: is|'s| was| does| do| did| are)? my|when am i|where am i|what did i (?:tell|say|mention)|do you (?:remember|recall|know) (?:my|what|when|where|who|if|whether|how)|remind me (?:what|when|where|who|how))\b/i;

/** A "my" question that asks for advice or knowledge: "what's my best move?", "what do my numbers mean?". */
const ASKS_ADVICE =
  /\b(?:mean|means|should|could|would|best|better|nearest|closest|option|options|sign|recommend|advice|think)\b/i;

/** Days everyone shares, not facts about the caller. */
const HOLIDAYS =
  /^(?:christmas|xmas|easter|thanksgiving|halloween|hanukkah|chanukah|diwali|eid|ramadan|passover|valentine|valentines)$/i;

const MONTHS_DAYS =
  /\b(?:january|february|march|april|may|june|july|august|september|october|november|december|monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/i;

/** Capitalised words that are not specifics, wherever they sit. */
const NOT_SPECIFIC = new Set([
  'i',
  "i'm",
  "i've",
  "i'd",
  "i'll",
  'oh',
  'ok',
  'okay',
  'yes',
  'yeah',
  'no',
  'and',
  'but',
  'so',
  'well',
  'hey',
  'hi',
  'ferni',
  'mom',
  'dad',
  'god',
]);

const NUMBER_WORDS = [
  'zero',
  'one',
  'two',
  'three',
  'four',
  'five',
  'six',
  'seven',
  'eight',
  'nine',
  'ten',
  'eleven',
  'twelve',
];

/** A word as the record and a claim both read it: no possessive 's, "14th" as "14". */
const bare = (word: string): string =>
  word.replace(/'s$/i, '').replace(/^(\d+)(?:st|nd|rd|th)$/i, '$1');

const MONTH_NAMES = [
  'january',
  'february',
  'march',
  'april',
  'may',
  'june',
  'july',
  'august',
  'september',
  'october',
  'november',
  'december',
];
const DAY_NAMES = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];

/** A tool's ISO date ("2027-01-05T08:30") as it is spoken: "tuesday january 5 2027 8:30". */
const spokenDates = (text: string): string =>
  text.replace(
    /(?<![\w-])(\d{4})-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])(?:[T ](\d{2}):(\d{2}))?/g,
    (_all, y, m, d, h, min) => {
      const day = DAY_NAMES[new Date(Date.UTC(Number(y), Number(m) - 1, Number(d))).getUTCDay()];
      const time = h === undefined ? '' : ` ${Number(h)}:${min}`;
      return `${day} ${MONTH_NAMES[Number(m) - 1] ?? ''} ${Number(d)} ${y}${time}`;
    }
  );

const words = (text: string): string[] =>
  (
    spokenDates(text)
      .toLowerCase()
      .match(/[a-z0-9']+/g) ?? []
  ).map(bare);

/** The specifics in a sentence: capitalised words past the first, months and days, numbers. */
function specificsOf(sentence: string): string[] {
  const out = new Set<string>();
  const tokens = plain(sentence).match(/[A-Za-z0-9][A-Za-z0-9']*/g) ?? [];
  tokens.forEach((raw, i) => {
    const token = bare(raw);
    const lower = token.toLowerCase();
    if (NOT_SPECIFIC.has(lower) || TEAM_FIRST_NAMES.has(lower) || HOLIDAYS.test(token)) return;
    if (/^\d+$/.test(token)) out.add(lower);
    else if (/\d/.test(token) || /^[A-Z]{2,}$/.test(token))
      return; // "Q3", "US", "3pm"
    else if (MONTHS_DAYS.test(token)) out.add(lower);
    else if (i > 0 && /^[A-Z][a-z]/.test(token)) out.add(lower);
  });
  return [...out];
}

/** A whole-word find, with a small number matching its word and the reverse. */
function inRecord(specific: string, record: Set<string>): boolean {
  if (record.has(specific)) return true;
  const n = /^\d+$/.test(specific) ? Number(specific) : NUMBER_WORDS.indexOf(specific);
  if (n < 0 || n >= NUMBER_WORDS.length) return false;
  return record.has(String(n)) || record.has(NUMBER_WORDS[n]);
}

/** True when a sentence names one of these specifics: words built on a claim that was cut. */
export const namesAnyOf = (sentence: string, specifics: readonly string[]): boolean =>
  specifics.some((specific) => inRecord(specific, new Set(words(sentence))));

/** True when the caller asked Ferni to recall something of their own life. */
export function asksToRecall(callerWords: string): boolean {
  const asks = plain(callerWords).match(/[^.?!]*\?/g) ?? [];
  return asks.some((ask) => RECALL_ASK.test(ask) && !ASKS_ADVICE.test(ask));
}

/** What the caller is said to have said, cleaned for the honest line. */
const cleanSaid = (text: string): string | undefined =>
  text
    .replace(/^[,\s]+/, '')
    .replace(/[.!]+["”’')\]]*$/, '')
    .trim() || undefined;

/** The sentence's memory claim, if it makes one. A question is never a claim. */
export function memoryClaimOf(sentence: string, selfAsk: boolean): MemoryClaim | undefined {
  const text = plain(sentence).trim();
  if (!text || /\?\s*["”’')\]]*$/.test(text) || AGREEING.test(text)) return undefined;
  const remember = text.match(CITED_REMEMBER);
  const cited = remember ? undefined : text.match(CITED_SAID);
  if (remember || cited) {
    const said = remember
      ? cleanSaid(remember[2] ? remember[3] : `${remember[1]} ${remember[3]}`)
      : cleanSaid(cited?.[1] ?? '');
    const verb =
      !remember && /\b(?:mentioned|brought up|shared)\b/i.test(text) ? 'mention' : 'tell';
    return { kind: 'cited', specifics: specificsOf(text), said, verb };
  }
  if (!selfAsk || !ABOUT_THEM.test(text)) return undefined;
  const specifics = specificsOf(text);
  return specifics.length ? { kind: 'answer', specifics } : undefined;
}

/** Does the record hold what the claim says? */
export function claimGrounded(claim: MemoryClaim, grounding: Grounding): boolean {
  const record = new Set(words(claim.kind === 'answer' ? grounding.beforeAsk : grounding.all));
  if (claim.specifics.length) return claim.specifics.every((s) => inRecord(s, record));
  // No specifics: a paraphrase of how they feel ("you said work has been crazy") is
  // listening, not a memory to check.
  return true;
}

/** The text of one chat item: a message's words, a tool result's output. */
function textOfItem(item: Item & { output?: unknown }): string {
  if (item.type === 'function_call_output') {
    return typeof item.output === 'string' ? item.output : '';
  }
  if (item.type !== 'message') return '';
  if (typeof item.textContent === 'string') return item.textContent;
  const content = Array.isArray(item.content) ? item.content : [item.content];
  return content.filter((part): part is string => typeof part === 'string').join(' ');
}

/** The caller's own words in an item: never a turn-context note or the "nothing new" note. */
function callerWordsOf(item: Item): string {
  if (item.type !== 'message' || item.role !== 'user') return '';
  const words = spokenOf(item);
  return words === NO_NEW_WORDS_NOTE ? '' : words;
}

/** Where the caller's latest words are, or -1. */
function lastAskIndex(items: readonly Item[]): number {
  for (let i = items.length - 1; i >= 0; i -= 1) if (callerWordsOf(items[i])) return i;
  return -1;
}

/**
 * What Ferni was given on this request, without his own replies. Turn-context notes
 * (recall rides in them) and instructions count. beforeAsk leaves out the questions in
 * the caller's latest turn, but keeps the rest of it ("My sister Priya is visiting.").
 */
export function groundingOf(chatCtx: { items: readonly unknown[] }): Grounding {
  const items = chatCtx.items as ReadonlyArray<Item & { output?: unknown }>;
  const lastAsk = lastAskIndex(items);
  const parts = items.map((item) =>
    item.type === 'message' && item.role === 'assistant' ? '' : plain(textOfItem(item))
  );
  // The caller's question can't ground its own answer; the rest of their turn can.
  const before = parts.map((part, i) => (i === lastAsk ? part.replace(/[^.?!\n]*\?/g, ' ') : part));
  return { all: parts.join('\n'), beforeAsk: before.join('\n') };
}

/** The caller's latest words, or empty. */
export function lastAskOf(chatCtx: { items: readonly unknown[] }): string {
  const items = chatCtx.items as readonly Item[];
  const i = lastAskIndex(items);
  return i < 0 ? '' : plain(callerWordsOf(items[i]));
}

/**
 * What Ferni says instead of a claim he can't point to. A cited claim becomes the
 * question it should have been; an answer becomes an honest "not told me yet".
 * Voice text rules: commas and full stops only, no dashes or ellipses.
 */
export function honestMemoryLine(claim: MemoryClaim): string {
  if (claim.kind === 'cited' && claim.said && claim.said.split(/\s+/).length <= 18) {
    const ask = claim.verb === 'mention' ? 'did you mention' : 'did you tell me';
    return `Wait, ${ask} ${claim.said}? I might be mixing that up.`;
  }
  if (claim.kind === 'cited') return 'I might be mixing that up, so tell me again?';
  return "Hmm, I don't think you've told me that one yet. Fill me in?";
}
