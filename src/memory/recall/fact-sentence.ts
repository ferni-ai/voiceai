/**
 * A stored fact as one full sentence, for search by meaning.
 *
 * "Maya relation: aunt" sits far from "how's my aunt doing?"; "Maya is my aunt." sits close.
 *
 * Plain code, so writing it costs nothing and never invents: every word of the value is kept.
 *
 * @module memory/recall/fact-sentence
 */
import type { RecallFact } from './session-recall.js';

const SELF = /^(?:speaker|user|me|self)$/i;

/** How each kind of fact reads after "I" and after someone's name. Others: "My <key>: <value>". */
const SAID_AS: ReadonlyArray<[keys: RegExp, i: string, they: string]> = [
  [/^(?:city|location|home|lives_in|residence)$/, 'I live in', 'lives in'],
  [/^(?:employer|company|workplace|works_at)$/, 'I work at', 'works at'],
  [/^(?:role|job|occupation|profession|job_title)$/, 'I work as', 'works as'],
  [/^(?:birthday|birth_date|date_of_birth)$/, 'My birthday is', 'has a birthday on'],
  [/^(?:school|university|college)$/, 'I go to school at', 'goes to school at'],
  [/^(?:pet|pets|dog|cat)$/, 'I have a pet,', 'has a pet,'],
  [/^(?:health_note|health|condition|injury|illness)$/, 'My health:', 'has a health matter:'],
  [/^(?:goals?|plans?)$/, 'I want to do this:', 'wants to do this:'],
  [/^(?:preference|likes|favou?rite)$/, 'I like', 'likes'],
  [/^(?:habit|routine)$/, 'I do this regularly:', 'does this regularly:'],
];

/** Each person's relation to the caller, by lower-case name, from the facts that state one. */
export function relationsOf(
  facts: ReadonlyArray<Pick<RecallFact, 'entity' | 'key' | 'value'>>
): ReadonlyMap<string, string> {
  const out = new Map<string, string>();
  for (const f of facts) {
    const relation = f.value.replace(/\s+of (?:the )?(?:user|caller|speaker)$/i, '').trim();
    const plain = /^[a-z][a-z -]{1,30}$/i.test(relation);
    if (/^relation(?:ship)?$/.test(f.key) && !SELF.test(f.entity) && plain)
      out.set(f.entity.toLowerCase(), relation.toLowerCase());
  }
  return out;
}

/** The fact as a sentence about the caller or someone in their life. */
export function factSentence(
  f: Pick<RecallFact, 'entity' | 'key' | 'value'>,
  relations: ReadonlyMap<string, string> = new Map()
): string {
  const self = SELF.test(f.entity);
  const relation = self ? undefined : relations.get(f.entity.toLowerCase());
  const value = f.value.trim().replace(/[.\s]+$/, '');
  if (relation && /^relation(?:ship)?$/.test(f.key)) return `${f.entity} is my ${relation}.`;
  const who = relation ? `My ${relation} ${f.entity}` : f.entity;
  const said = SAID_AS.find(([keys]) => keys.test(f.key));
  if (said) return `${self ? said[1] : `${who} ${said[2]}`} ${value}.`;
  const key = f.key.replace(/_/g, ' ').trim();
  return `${self ? 'My' : `${who}'s`} ${key}: ${value}.`;
}
