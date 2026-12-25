/**
 * KNOWN_PEOPLE_ONLY (off by default): People in What Ferni Knows lists people.
 *
 * A stored fact is about whatever the extractor named (dynamic_facts' entityName), and the
 * view filed every subject that wasn't the caller under People: objects, apps and "them"
 * included, each as a raw "attribute: value" line.
 *
 * With the flag on, a relation ("Mom", "my brother") is a person. Any other subject is filed
 * by what the extractor said it is (dynamic_entities' type: person, place, organization,
 * thing...); with no stored type, a capitalised name is a person. Anything else goes under
 * your life now, named ("Kites: flies them at the lake"). So does a subject that stands in
 * for nobody ("Them", "unknown item"): recall can still use the fact, so the caller must be
 * able to see and forget it here.
 * Nothing stored is changed: this is how the view reads it.
 *
 * Pure: no I/O.
 *
 * @module intelligence/memory-view/known-people
 */
import { flagOn, type Env } from '../../config/env-flag.js';
import { couldBePerson, isStandInSubject, relationOf } from '../../memory/index.js';

export function knownPeopleOnlyOn(env: Env = process.env): boolean {
  return flagOn('KNOWN_PEOPLE_ONLY', env);
}

/** Subject (lower-cased) → its stored entity type (lower-cased), as dynamic_entities has it. */
export type EntityKinds = ReadonlyMap<string, string>;

export type SubjectPlace = 'person' | 'thing';

/**
 * Where a subject other than the caller belongs in the view. `saidPerson`: the fact's own
 * store already says the subject is a person (a world fact's subjectKind).
 */
export function placeOfSubject(
  subject: string,
  kinds: EntityKinds,
  saidPerson = false
): SubjectPlace {
  const name = subject.trim();
  if (isStandInSubject(name)) return 'thing';
  if (saidPerson || relationOf(name)) return 'person';
  const kind = kinds.get(name.toLowerCase());
  if (kind) return kind === 'person' ? 'person' : 'thing';
  return couldBePerson(name) && /^\p{Lu}/u.test(name) ? 'person' : 'thing';
}

/** Keys that say nothing a reader needs: the value carries it all. */
const EMPTY_KEY =
  /^(?:attribute|attributes|other|status|state|fact|info|information|detail|details|note|notes|description|event|value|general)$/i;

const capitalised = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

/** A detail's key (undefined when it says nothing or the value already says it) and value. */
function partsOf(detail: string): { key?: string; value: string } {
  const at = detail.indexOf(':');
  if (at < 0) return { value: detail.trim() };
  const key = detail.slice(0, at).replace(/_/g, ' ').trim();
  const value = detail.slice(at + 1).trim();
  if (!value) return { value: key };
  const says = key && !EMPTY_KEY.test(key) && !value.toLowerCase().startsWith(key.toLowerCase());
  return says ? { key, value } : { value };
}

/**
 * A stored "key: value" detail as words: "status: learning the oboe" → "Learning the oboe",
 * "favorite soup: leek" → "Favorite soup: leek", "job: beekeeper" → "Job: beekeeper".
 */
export function readableDetail(detail: string): string {
  const { key, value } = partsOf(detail);
  return key === undefined ? capitalised(value) : `${capitalised(key)}: ${value}`;
}

/**
 * A thing's detail with its name in front: "Canoe, color: green", "Kites: flies them at the
 * lake". The value keeps its own capitals ("Canoe: Ravenna Lake trip").
 */
export function namedDetail(about: string, detail: string): string {
  const { key, value } = partsOf(detail);
  const name = capitalised(about);
  return key === undefined ? `${name}: ${value}` : `${name}, ${key}: ${value}`;
}
