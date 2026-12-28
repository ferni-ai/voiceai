/**
 * Who a fact in the one store is about, as its key: `self`, `person:sam-rivera`, `entity:李明`.
 *
 * The key was ASCII only, so a name in another script left nothing and its facts were skipped,
 * "Ольга Smith" was filed as "smith", and "Łukasz" as "ukasz". With FACT_NAMES_ANY_SCRIPT=on
 * those names keep their own letters (person-key.ts nameTokens). A name whose letters all have
 * an ASCII form keeps the key it has: "José" is still "jose".
 *
 * Pure: no I/O.
 *
 * @module memory/domain/subject-id
 */
import { flagOn, type Env } from '../../config/env-flag.js';
import { nameTokens } from './person-key.js';

const MAX_SLUG = 80;
const SUBJECT_ID = /^[\p{L}\p{M}\p{N}_:.@+-]{1,200}$/u;

/** Whether a stored subject id has the shape a key has; read whatever the flag says. */
export const isSubjectId = (x: unknown): x is string => typeof x === 'string' && SUBJECT_ID.test(x);

/** The name part of a key, or '' when the name has nothing to key on. */
export function nameSlug(name: string, env: Env = process.env): string {
  const plain = name.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();
  if (flagOn('FACT_NAMES_ANY_SCRIPT', env) && /[^\P{L}a-z]/u.test(plain)) {
    return Array.from(nameTokens(name).join('-')).slice(0, MAX_SLUG).join('');
  }
  return plain
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, MAX_SLUG);
}

/**
 * Whether a key is the one `name` is filed under: "entity:mary-jane" for "Mary-Jane",
 * "person:o-brien" for "O'Brien", "entity:jose" for "José". A key that lost part of the name,
 * as names with a letter that has no a-z form do with the flag off ("entity:smith" for
 * "Ольга Smith", "entity:ukasz" for "Łukasz"), is not a match: it may be another Smith's.
 */
export function isSubjectNamed(subjectId: string, name: string): boolean {
  const slug = nameSlug(name, { FACT_NAMES_ANY_SCRIPT: 'on' });
  return slug !== '' && /^\w+:/.test(subjectId) && subjectId.replace(/^\w+:/, '') === slug;
}

/**
 * The name part of the key `name` had with the flag off, when that lost letters: "ukasz" for
 * "Łukasz", "smith" for "Ольга Smith". `whole` when every word of the name left something in
 * it, so it isn't just another word of theirs ("smith" may be any Smith's). Null when the key
 * lost nothing.
 */
export function cutDownSlug(name: string): { slug: string; whole: boolean } | null {
  const off = { FACT_NAMES_ANY_SCRIPT: 'off' };
  const slug = nameSlug(name, off);
  if (!slug || slug === nameSlug(name, { FACT_NAMES_ANY_SCRIPT: 'on' })) return null;
  const words = name.trim().split(/\s+/);
  return { slug, whole: words.every((word) => nameSlug(word, off) !== '') };
}

/** The name part of every key `name` is filed under, with the flag on or off: "łukasz", "ukasz". */
export const nameKeys = (name: string): string[] => [
  ...new Set(
    ['on', 'off']
      .map((FACT_NAMES_ANY_SCRIPT) => nameSlug(name, { FACT_NAMES_ANY_SCRIPT }))
      .filter(Boolean)
  ),
];

/** A key read back as a name: "person:sam-rivera" is "Sam Rivera". '' when nothing is left. */
export const subjectWords = (subjectId: string): string =>
  subjectId
    .replace(/^\w+:/, '')
    .replace(/[-_]+/g, ' ')
    .trim()
    .replace(/(?<![\p{L}\p{M}\p{N}])\p{Ll}/gu, (letter) => letter.toUpperCase());
