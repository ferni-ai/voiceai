/**
 * SELF_MEMORY_OWN_FACTS: the save-time self-memory filter (FERNI_SELF_MEMORY) keeps more of
 * Ferni's own facts and catches caller leaks that carry no name (#4763). No model: every rule
 * here is a word check against the fact and his biography, so a stored fact never leaves the
 * process.
 *
 * Kept that the filter used to drop:
 * - a preference or something he perceived, worded like a hypothetical ("would rather hike",
 *   "could hear the wind");
 * - call words about his own people ("misheard what his wife said", "the chat with his sister");
 * - a caller name his biography gives one of his people (his mentor, his team).
 * Dropped that it used to keep (`notInBiography`): a family or household role, a present job or
 * a home or origin that his biography never names. Past jobs and homes, and jobs and homes that
 * belong to someone else, are kept. With no biography, nothing is checked.
 *
 * @module agents/personas/self-memory-own
 */

import { type Env, flagOn } from '../../config/env-flag.js';

export function ownFactsEnabled(env: Env = process.env): boolean {
  return flagOn('SELF_MEMORY_OWN_FACTS', env);
}

/** A preference or a perception, not a joke: "Ferni would rather hike than run". */
export const HIS_LEANING = /^[\w-]+(?:'s)?\s+(?:would rather|could (?:hear|see|smell|feel))\b/i;

const PEOPLE =
  'wife|husband|sister|brother|siblings?|mom|mother|dad|father|parents|mentor|team|family|son|daughter|kids';
/**
 * Call words about his own people are his life, not the call: "misheard what his wife said".
 * Never "their": that is the caller's family.
 */
export const HIS_PEOPLE = new RegExp(`\\bhis\\s+(?:${PEOPLE})\\b`, 'i');
const ROLE_WORD = new RegExp(
  `\\b(?:${PEOPLE}|friends?|teammates?|coworkers?|colleagues?|partner|neighbou?rs?)\\b`,
  'i'
);
/**
 * A person who isn't him, in the words before a job: "his friend", "she". Not "he": in a fact about
 * him, "says he has a new job" is his.
 */
const SOMEONE_ELSE = new RegExp(
  `\\b(?:${PEOPLE}|friends?|cousins?|neighbou?rs?|coworkers?|colleagues?|roommates?|partner|someone|somebody|she|they|her|him|them)\\b`,
  'i'
);

const escape = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const named = (words: string, text: string): boolean =>
  new RegExp(`\\b(?:${words})\\b`, 'i').test(text);

/**
 * A caller name his biography gives one of his people ("Tanaka" for "my mentor Tanaka-san"):
 * same case, not a sentence's first word, in a sentence that names a person ("my team: Maya").
 * A word the biography only uses otherwise ("made peace with my dad") is still the caller's.
 */
function inBiography(name: string, biography: string): boolean {
  const asName = new RegExp(`\\S.*\\b${escape(name)}\\b`);
  return biography
    .split(/[.!?\n]+/)
    .some((s) => ROLE_WORD.test(s) && asName.test(s.replace(/^[^A-Za-z]+/, '')));
}

/** The caller names left once the ones his biography gives his own people are taken out. */
export function withoutHisPeople(callerNames: string[], biography: string): string[] {
  return callerNames.filter((n) => !inBiography(n, biography));
}

/** Roles the biography has to name before a fact may give him one. */
const ROLES = [
  'sons?|daughters?|kids|children|child|baby',
  'husband',
  'roommates?',
  'landlord',
  'boss',
] as const;
/**
 * One optional word before the role. The word has no apostrophe, so "his wife's boss" (the wife's)
 * never matches.
 */
const ROLE_AFTER = (role: string): string => `\\s+(?:[\\w-]+\\s+)?(?:${role})(?![\\w-])`;
/** "his roommate", "has a son": only in a fact whose subject is him. */
const HIS_ROLE = (role: string): RegExp =>
  new RegExp(
    `\\b(?:his|has(?!\\s+(?:no|not)\\b)(?:\\s+(?:a|an|two|three|four|\\d+))?)${ROLE_AFTER(role)}`,
    'i'
  );
/** "Ferni's landlord", "Ferni's new roommate". */
const OWNS_ROLE = (subject: string, role: string): RegExp =>
  new RegExp(`^${subject}'s${ROLE_AFTER(role)}`, 'i');
const BIO_ROLE = (role: string): RegExp => new RegExp(`\\b(?:my|our)${ROLE_AFTER(role)}`, 'i');

/**
 * A sentence adverb before the verb: "Ferni now works", "Ferni honestly grew up in". Not one that
 * says it didn't happen: "nearly moved to", "hardly works".
 */
const ADVERB =
  '(?:just|recently|finally|now|still|actually|originally|really|also|(?!(?:nearly|hardly|barely|rarely|scarcely|supposedly|allegedly|reportedly)\\b)[a-z]+ly)\\s+';
/**
 * "Ferni works as a nurse", "now works nights", "is employed by Acme", "is at Acme Labs": present,
 * and his.
 */
const WORKS = new RegExp(
  `^\\S+\\s+(?:${ADVERB})?(?:(?:works|is working|has been working|started working)\\s+(as|at|for|in|nights|night shifts|shifts|full-time|part-time)|is employed\\s+(as|at|by|for|in)|is\\s+(?:${ADVERB})?(at))\\b\\s*(.*)`,
  'i'
);
/**
 * With no job title, "works at/for/in" is a job only by its object: a workplace ("at the bank"), a
 * named employer ("at Acme", "for iQuill", "at lumora.io", "at the Halvorsen Group") or a field
 * ("in finance", "in public health", "in the health care industry"). Not "for hours on his
 * garden", "in the garden", "in clay" or "in pairs". "Is at" is a job only at a company ("is at
 * Acme Labs") or with a title: not "is at the bank" or "is at Lake Tahoe".
 */
const WORKPLACE =
  /^(?:an?|the)\s+(?:[\w-]+\s+){0,2}(?:hospital|clinic|bank|office|firm|store|shop|school|restaurant|cafe|factory|warehouse|company|startup|hotel|lab|agency|industry|sector|department)\b/i;
const EMPLOYER = /^(?:the\s+)?(?:[A-Z0-9]|[a-z]+[A-Z]|[a-z][\w-]*\.(?:com|io|ai|co|app|net|org)\b)/;
const COMPANY =
  /^(?:the\s+)?(?:[A-Z0-9]|[a-z]+[A-Z])[\w&.-]*(?:\s+[A-Z][\w&.-]*)*\s+(?:Inc|Group|Corp|Corporation|LLC|Ltd|Labs|Co|Company|Partners|Systems|Technologies)\b/;
const FIELD_WORD =
  'care|real|estate|services?|support|resources|engineering|development|health|education|relations|policy|sales|marketing|management|design|research|sciences?|administration|accounting|logistics|finance|banking|insurance|consulting|retail|hospitality|media|journalism|publishing|construction|manufacturing|nursing|medicine|tech|technology|security|operations|analytics|safety|planning|government|aviation|energy|law';
const FIELD = new RegExp(
  `^(?!(?:an?|the|his|my|our|their|her|clay|wood|watercolou?rs?|oils?|acrylics?|pastels?|charcoal|ink|bursts|batches|silence|pairs|teams|groups)\\b)[a-z][\\w-]*(?:\\s+(?:${FIELD_WORD})){0,2}(?=[,.;]|\\s+(?:at|for|in|on|now|these|since|and|but|so|as|downtown|remotely|from|with)\\b|$)`
);
const NEW_JOB = /\b(?:his|a) (?:job interview|new job)\b/i;
const TOLD = /\b(?:told|tells?|telling) [A-Z][\w-]*(?:\s+[A-Z][\w-]*)? about\b/g;
const OCCUPATION =
  /\bas an?\s+([a-z][\w -]*?)(?=[,.;]|\s+(?:at|in|for|on|with|and|who|since)\b|$)/i;
/** "works nights" is a job; "works at/by/for/in" or "is at" is one only by a title or its object. */
function worksAsJob(fact: string, works: RegExpExecArray): boolean {
  const object = works[4] ?? '';
  if (works[3] !== undefined) return OCCUPATION.test(fact) || COMPANY.test(object);
  const how = (works[1] ?? works[2] ?? '').toLowerCase();
  if (!['at', 'by', 'for', 'in'].includes(how)) return true;
  const field = how === 'in' && FIELD.test(object);
  return OCCUPATION.test(fact) || WORKPLACE.test(object) || EMPLOYER.test(object) || field;
}
/** A job that is his: "Ferni is nervous about his job interview", not "helped his friend to a new job". */
function hisJob(fact: string, subjectLength: number): boolean {
  const works = WORKS.exec(fact);
  if (works && worksAsJob(fact, works)) return true;
  const job = NEW_JOB.exec(fact);
  // "told Maya about his new job": whom he told is not whose job it is.
  const before = job ? fact.slice(subjectLength, job.index).replace(TOLD, ' ') : '';
  return job !== null && !SOMEONE_ELSE.test(before) && !/\b[A-Z][a-z]/.test(before);
}
/**
 * "Ferni grew up in Ohio", "Ferni honestly grew up in Ohio", "Ferni, who grew up in Ohio, ...":
 * the verb follows him, so not "lived in Japan", "never moved to", or a home in what someone else
 * said.
 */
const HOME = (subject: string): RegExp =>
  new RegExp(
    `^${subject}(?:,\\s*who)?\\s+(?:${ADVERB})?(?:grew up in|was (?:${ADVERB})?born in|is (?:${ADVERB})?from|comes from|lives in|is living in|moved to)\\s+((?:[A-Z][\\w-]*\\s?)+)`
  );

/** The role a fact gives him: "his roommate", "Ferni and his son", "Ferni's boss". */
function roleOf(fact: string, subject: string, his: boolean): string | undefined {
  const withHis = new RegExp(`^${subject}\\s+and\\s+his\\b`, 'i').test(fact);
  return ROLES.find(
    (role) => ((his || withHis) && HIS_ROLE(role).test(fact)) || OWNS_ROLE(subject, role).test(fact)
  );
}

/**
 * True when the fact gives him a role, present job or home his biography never names. Only facts
 * whose subject is him count ("Ferni works", not "Ferni's wife works").
 */
export function notInBiography(fact: string, biography: string, personaName = 'Ferni'): boolean {
  if (!biography) return false;
  const subject = escape(personaName);
  const his = new RegExp(`^${subject}\\b(?!'s)(?!\\s+and\\b)`, 'i').test(fact);
  const role = roleOf(fact, subject, his);
  if (role !== undefined) return !BIO_ROLE(role).test(biography);
  if (!his) return false;
  if (hisJob(fact, personaName.length)) {
    const job = fact.match(OCCUPATION)?.[1]?.trim();
    return !job || !named(escape(job), biography);
  }
  const place = fact.match(HOME(subject))?.[1]?.trim();
  return place !== undefined && !named(escape(place), biography);
}
