/**
 * The caller card as prompt lines (spec §5.4.3). Pure. The guards run here, in code: each line
 * goes through the person model's line guard (forgotten, sensitive, contact data) after its
 * markup is stripped, and the card is capped at MAX_CARD_CHARS by dropping whole lines from
 * the lowest priority up (Coming up, Recent calls, People, Home, Can't have).
 *
 * @module agents/multi-agent/caller-card/render
 */
import { limitIsSafe, lineIsSafe, oneLine } from '../../../intelligence/person-model/index.js';
import { relationOf, relationWords } from '../../../memory/index.js';
import type { CallerCard, CardPerson } from './types.js';

const MAX_CARD_CHARS = 1200;

const HEADER = 'What you know about them (private; never read it out):';
const CLOSING =
  'Use this like a friend would. Do not raise any of it unless they do or your hello already did.';

interface CardRenderOptions {
  /** memory_state/forgotten, re-read at this persona's setup; null when that read missed its time. */
  forgottenTopics: string[] | null;
}

/** Said when it matters, not only when they raise it: the closing line would keep it back. */
const CANT_HAVE_USE =
  "Keep food, drink, medicine and plans you suggest clear of this, and if they ask what they can't have, tell them";

/** Six of these, Home and the fixed lines fit MAX_CARD_CHARS, so one long fact can't cost the rest. */
const MAX_LIMIT_CHARS = 125;
const clip = (text: string): string =>
  text.length <= MAX_LIMIT_CHARS
    ? text
    : text.slice(0, MAX_LIMIT_CHARS + 1).replace(/[\s,;]+\S*$/, '');

const named = (people: CardPerson[]): string =>
  people.map((p) => `${p.name} (${p.relation})`).join(', ');

/** "People: Priya (sister). Rose (grandma) may come up; let them lead." or null with no one. */
function peopleLine(people: CardPerson[]): string | null {
  const hard = people.filter((p) => p.sensitive);
  const parts = [
    named(people.filter((p) => !p.sensitive)),
    hard.length > 0 ? `${named(hard)} may come up; let them lead` : '',
  ].filter((s) => s !== '');
  if (parts.length === 0) return null;
  return `- People: ${parts.join('. ')}. If they name anyone else, never guess who that is.`;
}

const assemble = (lines: string[]): string =>
  lines.length === 0 ? '' : [HEADER, ...lines, CLOSING].join('\n');

/** The card's lines, or '' when nothing is left to say. */
export function renderCallerCard(card: CallerCard, opts: CardRenderOptions): string {
  // A null read can't name what was forgotten: Can't have and People are dropped whole, as
  // Coming up will be once it exists; Home and Recent calls are checked against nothing.
  const forgottenTopics = opts.forgottenTopics ?? [];
  const fit = (text: string): string | null => {
    const s = oneLine(text);
    return s && lineIsSafe(s, { forgottenTopics }) ? s : null;
  };
  const place = card.home && fit(card.home.value.place);
  // Forgotten as recall matches a fact (subject, key, value), the key also in words ("where I live").
  const home = place && fit(`User home where they live ${place}`) ? place : null;
  const limits = (opts.forgottenTopics === null ? [] : (card.cantHave?.value ?? []))
    .map(oneLine)
    // Checked as recall matches a fact of theirs, and as "my allergies" or "what I can't eat".
    .filter(
      (l) =>
        l !== '' && limitIsSafe(`User can't have can't eat allergies ${l}`, { forgottenTopics })
    );
  const people = (opts.forgottenTopics === null ? [] : (card.people?.value ?? [])).filter((p) =>
    // As recall matches it, and by any word for the relation: "my mom" for a mother
    limitIsSafe(`User ${p.name} ${relationWords(relationOf(p.relation) ?? '').join(' ')}`, {
      forgottenTopics,
    })
  );
  // In priority order: the last line is dropped first when the card is too long.
  const lines = [
    limits.length > 0 ? `- Can't have: ${limits.map(clip).join('; ')}. ${CANT_HAVE_USE}.` : null,
    home ? `- Home: ${home}.` : null,
    peopleLine(people),
  ].filter((l): l is string => l !== null);
  while (lines.length > 0 && assemble(lines).length > MAX_CARD_CHARS) lines.pop();
  return assemble(lines);
}
