/**
 * Which memory docs a removal treats as being about the person removed: matched by name or by
 * the id a mentioned person gets, and for canonical facts by whose dynamic facts they came from.
 *
 * @module services/contacts/person-removal-matchers
 */

import type { FactCopies } from '../../memory/index.js';
import { mentionedPersonId } from './people-list.js';

export type Data = Record<string, unknown>;
export type Memory = typeof import('../../memory/index.js');
type IsSubjectNamed = Memory['isSubjectNamed'];

export const normName = (s: unknown): string =>
  String(s ?? '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');

const isLive = (d: Data): boolean => typeof d.forgottenAt !== 'string';

function subjectMatchesName(
  subjectId: unknown,
  names: ReadonlySet<string>,
  isSubjectNamed: IsSubjectNamed,
  mentionedId?: string
): boolean {
  const raw = String(subjectId ?? '').trim();
  if (!raw) return false;
  const cleaned = raw
    .replace(/^\w+:/, '')
    .replace(/[-_]+/g, ' ')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
  if (names.has(cleaned) || [...names].some((n) => isSubjectNamed(raw, n))) return true;
  return Boolean(mentionedId && cleaned && mentionedPersonId(cleaned) === mentionedId);
}

export function docMatchesPerson(
  data: Data,
  names: ReadonlySet<string>,
  isSubjectNamed: IsSubjectNamed,
  mentionedId?: string
): boolean {
  const entity = normName(data.entityName);
  const value = normName(data.value);
  if (entity && names.has(entity)) return true;
  if (value && names.has(value)) return true;
  if (subjectMatchesName(data.subjectId, names, isSubjectNamed, mentionedId)) return true;
  if (mentionedId) {
    if (entity && mentionedPersonId(entity) === mentionedId) return true;
    if (value && mentionedPersonId(value) === mentionedId) return true;
  }
  return false;
}

export function relationshipMatchesPerson(
  data: Data,
  names: ReadonlySet<string>,
  mentionedId?: string
): boolean {
  const candidateName = normName(data.name ?? data.personName ?? data.displayName);
  if (!candidateName) return false;
  if (names.has(candidateName)) return true;
  return Boolean(mentionedId && mentionedPersonId(candidateName) === mentionedId);
}

/** A world fact names whom it is about in `subject` ("Nadia") and `subjectKey` ("person:nadia"). */
export const worldFactMatcher =
  (aboutThem: (d: Data) => boolean) =>
  (d: Data): boolean =>
    isLive(d) && aboutThem({ entityName: d.subject, subjectId: d.subjectKey, value: d.value });

/**
 * Which canonical facts to forget, read after dynamic_facts so `copies` knows whose dynamic
 * facts each was made from, plus a count of the kept ones that may still be theirs. `others`
 * is everyone else's names (saved, or on a live dynamic fact), null when not all were read.
 */
export function canonicalMatcher(
  memory: Memory,
  copies: FactCopies,
  seen: {
    known: ReadonlySet<string>;
    aboutThem: (d: Data) => boolean;
    others: ReadonlySet<string> | null;
  },
  dynamic: { complete: boolean }
): { matches: (d: Data) => boolean; unconfirmed: () => number } {
  const { known, aboutThem, others } = seen;
  // The keys their names had with the flag off where those lost letters ("Łukasz" -> "ukasz")
  const cut = [...known].map((n) => memory.cutDownSlug(n)).filter((c) => c !== null);
  const cutKeys = new Set(cut.map((c) => c.slug));
  const wholeKeys = new Set(cut.filter((c) => c.whole).map((c) => c.slug));
  // A key another name has, with the flag on or off ("Ukasz", a second "Łukasz"), isn't theirs
  const othersKeys = others === null ? null : new Set([...others].flatMap(memory.nameKeys));
  const noOneElses = (key: string): boolean => othersKeys !== null && !othersKeys.has(key);
  let unconfirmedFacts = 0;
  const matches = (d: Data): boolean => {
    if (!isLive(d)) return false;
    if (aboutThem(d)) return true;
    const from = copies.madeFrom(d);
    const key = String(d.subjectId ?? '').replace(/^\w+:/, '');
    if (from.theirs && !from.others) return true;
    // No dynamic fact left owns it: theirs when filed under the key their whole name had, no
    // other name has that key, and the dynamic facts were all read, so no source was another's
    if (from.orphaned && dynamic.complete && wholeKeys.has(key) && noOneElses(key)) return true;
    // Kept, but maybe theirs: one fact both said, or one under a cut-down key of their name
    // with a source no one's
    if (from.theirs || (from.unclaimed && cutKeys.has(key))) unconfirmedFacts += 1;
    return false;
  };
  return { matches, unconfirmed: () => unconfirmedFacts };
}

/**
 * Reads each dynamic fact: whether it is theirs and live. On the way it learns, for the
 * canonical facts read after, the name of someone known only by a hash, the names of everyone
 * else on a live fact, and which facts were made from whose.
 */
export function dynamicReader(
  copies: FactCopies,
  { known, others }: { known: Set<string>; others: Set<string> },
  aboutThem: (d: Data) => boolean,
  mentionedId: string | undefined
): (d: Data, id: string) => boolean {
  return (d, id) => {
    const entity = normName(d.entityName);
    if (mentionedId && entity && mentionedPersonId(entity) === mentionedId) known.add(entity);
    const about = aboutThem(d);
    if (!about && isLive(d) && entity) others.add(entity);
    // Theirs count once forgotten too, so asking again can finish; someone else's only while live
    if (about || isLive(d)) copies.add(id, d, about);
    return about && isLive(d);
  };
}
