/**
 * Notice his own repeats, whatever the words (REPEAT_AWARE=on, off by default).
 *
 * Seth (2026-12-29): Ferni keeps saying "honestly", and asked for wording that comes from what
 * was said on the call rather than from fixed rules. The lead-in gate (lead-in-gate.ts) handles a
 * fixed list of lead-ins. Phrases he loops on are different on every call ("that's such a big
 * step", "one small thing"), so no list can hold them. People don't avoid words; they just don't
 * say the same phrase reply after reply. Models do, because training favours the most typical
 * wording (Verbalized Sampling, arXiv 2510.01171).
 *
 * With the flag on, the turn reminder names up to MAX_NAMED three-word phrases that the agent
 * has said in REPEATS or more of this call's replies, most recent first, and asks for other
 * words. A phrase counts only with a content word in it, and never if the caller said it on the
 * call (echoing their words is what people do). Nothing is stored: it reads the call's own
 * history each turn, so it adds no model call and no delay. Never on a careful turn (crisis risk,
 * support first, heavy news, trouble): a reply that must carry set words keeps them.
 *
 * Measured by repeatedPhraseRate (scripts/voice-eval/word-habits.mjs).
 *
 * @module agents/personas/repeat-aware
 */

import { flagOn, type Env } from '../../config/env-flag.js';
import { TURN_CONTEXT_HEADER } from '../multi-agent/turn-context-header.js';

/** Replies a phrase must appear in before it is named. */
const REPEATS = 2;
/** Phrases named at most, so the note stays one short line. */
const MAX_NAMED = 3;

/** Long words that carry no content of their own ("about", "really"): never enough alone. */
const GLUE = new Set(
  'about after again always before being could doing going maybe might never other really right should something their there these thing things think those though where which while would yours'.split(
    ' '
  )
);

interface ItemView {
  type?: string;
  role?: string;
  textContent?: string;
}

const wordsOf = (text: string): string[] =>
  text
    .toLowerCase()
    .replace(/<[^>]+>|\[[^\]]*\]/g, ' ')
    .replace(/[’‘]/g, "'")
    .match(/[a-z']+/g) ?? [];

const isContent = (w: string): boolean => w.length >= 5 && !GLUE.has(w);

function phrasesOf(text: string): Set<string> {
  const ws = wordsOf(text);
  const out = new Set<string>();
  for (let i = 0; i + 2 < ws.length; i++) {
    const g = ws.slice(i, i + 3);
    if (g.some(isContent)) out.add(g.join(' '));
  }
  return out;
}

/** Spoken lines of the call, turn notes aside. */
function linesOf(items: readonly ItemView[], role: 'assistant' | 'user'): string[] {
  return items.flatMap((i) => {
    const text =
      (i.type === undefined || i.type === 'message') && i.role === role ? i.textContent : '';
    return text && !text.startsWith(TURN_CONTEXT_HEADER) ? [text] : [];
  });
}

/** Two phrases that share two words in a row, one running on from the other. */
function overlaps(a: string, b: string): boolean {
  const [a0, a1, a2] = a.split(' ');
  const [b0, b1, b2] = b.split(' ');
  return (a1 === b0 && a2 === b1) || (b1 === a0 && b2 === a1);
}

/** The phrases the agent has said in REPEATS+ replies of this call, most recent first. */
export function repeatedPhrases(items: readonly ItemView[]): string[] {
  const theirs = new Set(linesOf(items, 'user').flatMap((t) => [...phrasesOf(t)]));
  const count = new Map<string, number>();
  const lastSeen = new Map<string, number>();
  linesOf(items, 'assistant').forEach((reply, at) => {
    for (const p of phrasesOf(reply)) {
      count.set(p, (count.get(p) ?? 0) + 1);
      lastSeen.set(p, at);
    }
  });
  const looped = [...count].filter(([p, n]) => n >= REPEATS && !theirs.has(p)).map(([p]) => p);
  // One phrase per stretch of words: "such a big" and "a big step" are one habit.
  const kept: string[] = [];
  for (const p of looped.sort((a, b) => (lastSeen.get(b) ?? 0) - (lastSeen.get(a) ?? 0))) {
    if (!kept.some((k) => overlaps(k, p))) kept.push(p);
  }
  return kept.slice(0, MAX_NAMED);
}

/** The reminder line, or '' when the flag is off, the turn is careful, or nothing repeats. */
export function repeatNoteFor(
  items: readonly ItemView[],
  { careful, env = process.env }: { careful: boolean; env?: Env }
): string {
  if (careful || !flagOn('REPEAT_AWARE', env)) return '';
  const looped = repeatedPhrases(items);
  if (!looped.length) return '';
  const named = looped.map((p) => `"${p}"`).join(', ');
  return `You've already said ${named} more than once on this call. Put it another way this time, or leave it out.`;
}
