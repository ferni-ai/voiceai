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
 *   places, numbers, months, days) are all in the record, or, with no specifics,
 *   when most of its content words are.
 * - answer: the caller just asked about their own life ("where does my mom live?")
 *   and a plain statement about them carries specifics. Each specific must be in the
 *   record without counting the question itself, so a question can't ground its own
 *   answer ("Seattle" in "how did my move to Seattle go?").
 * Ferni's own earlier replies never ground a claim: a memory he invented once stays
 * invented when he repeats it.
 *
 * Matching is by whole words, case-insensitive; small numbers match their word.
 *
 * @module agents/personas/memory-claims
 */
import { plain, type Item } from './spoken-words.js';

export type MemoryClaimKind = 'cited' | 'answer';

export interface MemoryClaim {
  kind: MemoryClaimKind;
  /** Names, places, numbers, months and days in the sentence, lower-cased. */
  specifics: string[];
  /** For a cited claim: what the caller is said to have said, in their terms ("your sister moved"). */
  said?: string;
}

/** What the reply can be checked against: everything but Ferni's own words, with and without the latest ask. */
export interface Grounding {
  all: string;
  beforeAsk: string;
}

/** "You told me", "you mentioned", "last time you said", "I remember you ...", and what follows. */
const CITED =
  /\b(?:(?:you|you've|you have|you'd)\s+(?:told me|mentioned|said|shared|brought up)|(?:last time|the other day|before),?\s+you\s+(?:told me|mentioned|said|shared)|i remember(?: that)?(?: you| your)|didn't you (?:say|tell me|mention))\b(?:\s+(?:that|how)\b)?\s*(.*)$/i;

/** A statement about the caller or their people, as an answer to a question about their life. */
const ABOUT_THEM =
  /\b(?:you|your|you're|you've|you'll|you'd|she|he|they|her|his|their|it's|it is|that's|that was)\b/i;

/** The caller asked about their own life: a question with I, my or me in it. */
const SELF_ASK =
  /\b(?:my|i|me|i'm|am i|did i|do i|have i|was i|will i|mine)\b[^?]*\?|^(?:what|when|where|who|which|how|did|do|am|is|was|have)\b[^?]*\b(?:my|i|me)\b/i;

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

const STOP = new Set(
  (
    'that this with what when where have been were they them their there then than your yours you ' +
    'about would could should really just like know told said mentioned shared remember time last ' +
    'other from into over some more much very going doing something thing things before after ' +
    'because still also maybe even back right sure think thought feel felt want wanted'
  ).split(' ')
);

const words = (text: string): string[] => text.toLowerCase().match(/[a-z0-9']+/g) ?? [];

/** The specifics in a sentence: capitalised words past the first, months and days, numbers. */
export function specificsOf(sentence: string): string[] {
  const out = new Set<string>();
  const tokens = plain(sentence).match(/[A-Za-z0-9][A-Za-z0-9']*/g) ?? [];
  tokens.forEach((raw, i) => {
    const token = raw.replace(/'s$/i, '');
    const lower = token.toLowerCase();
    if (NOT_SPECIFIC.has(lower)) return;
    if (/^\d+$/.test(token)) out.add(lower);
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

const contentWords = (text: string): string[] =>
  words(text).filter((w) => w.length >= 4 && !STOP.has(w));

/** True when the caller's words ask about their own life. */
export function asksAboutSelf(callerWords: string): boolean {
  return SELF_ASK.test(plain(callerWords).trim());
}

/** The sentence's memory claim, if it makes one. A question is never a claim. */
export function memoryClaimOf(sentence: string, selfAsk: boolean): MemoryClaim | undefined {
  const text = plain(sentence).trim();
  if (!text || /\?\s*["”’')\]]*$/.test(text)) return undefined;
  const cited = text.match(CITED);
  if (cited) {
    const said = (cited[1] ?? '').replace(/[.!]+["”’')\]]*$/, '').trim();
    return { kind: 'cited', specifics: specificsOf(text), said: said || undefined };
  }
  if (!selfAsk || !ABOUT_THEM.test(text)) return undefined;
  const specifics = specificsOf(text);
  return specifics.length ? { kind: 'answer', specifics } : undefined;
}

/** Does the record hold what the claim says? */
export function claimGrounded(claim: MemoryClaim, grounding: Grounding): boolean {
  const record = new Set(words(claim.kind === 'answer' ? grounding.beforeAsk : grounding.all));
  if (claim.specifics.length) return claim.specifics.every((s) => inRecord(s, record));
  if (claim.kind === 'answer') return true;
  const content = contentWords(claim.said ?? '');
  if (!content.length) return true;
  const stems = new Set([...record].map((w) => w.slice(0, 5)));
  const found = content.filter((w) => stems.has(w.slice(0, 5))).length;
  return found * 2 >= content.length;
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

/** What Ferni was given on this request, without his own replies; beforeAsk also leaves out the latest caller turn. */
export function groundingOf(chatCtx: { items: readonly unknown[] }): Grounding {
  const items = chatCtx.items as ReadonlyArray<Item & { output?: unknown }>;
  let lastAsk = -1;
  items.forEach((item, i) => {
    if (item.type === 'message' && item.role === 'user' && textOfItem(item).trim()) lastAsk = i;
  });
  const parts = items.map((item) =>
    item.type === 'message' && item.role === 'assistant' ? '' : plain(textOfItem(item))
  );
  return {
    all: parts.join('\n'),
    beforeAsk: parts.filter((_, i) => i !== lastAsk).join('\n'),
  };
}

/** The caller's latest words, or empty. */
export function lastAskOf(chatCtx: { items: readonly unknown[] }): string {
  const items = chatCtx.items as readonly Item[];
  for (let i = items.length - 1; i >= 0; i -= 1) {
    const item = items[i];
    if (item.type === 'message' && item.role === 'user') {
      const text = textOfItem(item).split('\n')[0].trim();
      if (text) return plain(text);
    }
  }
  return '';
}

/**
 * What Ferni says instead of a claim he can't point to. A cited claim becomes the
 * question it should have been; an answer becomes an honest "not told me yet".
 * Voice text rules: commas and full stops only, no dashes or ellipses.
 */
export function honestMemoryLine(claim: MemoryClaim): string {
  if (claim.kind === 'cited' && claim.said && claim.said.split(/\s+/).length <= 18) {
    return `Wait, did you tell me ${claim.said}? I might be mixing that up.`;
  }
  if (claim.kind === 'cited') return 'I might be mixing that up, so tell me again?';
  return "Hmm, I don't think you've told me that one yet. Fill me in?";
}
