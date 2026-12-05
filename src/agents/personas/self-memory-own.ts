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
/** Call words about his own people are his life, not the call: "misheard what his wife said". */
export const HIS_PEOPLE = new RegExp(`\\b(?:his|their)\\s+(?:${PEOPLE})\\b`, 'i');

const escape = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const named = (words: string, text: string): boolean =>
  new RegExp(`\\b(?:${words})\\b`, 'i').test(text);

/** A caller name his biography also gives one of his people ("Tanaka" for Tanaka-san). */
export function inBiography(name: string, biography: string): boolean {
  return biography !== '' && named(escape(name), biography);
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
  new RegExp(`\\b(?:his|has (?:a|an|two|three|four|\\d+))${ROLE_AFTER(role)}`, 'i');
/** "Ferni's landlord", "Ferni's new roommate". */
const OWNS_ROLE = (subject: string, role: string): RegExp =>
  new RegExp(`^${subject}'s${ROLE_AFTER(role)}`, 'i');
const BIO_ROLE = (role: string): RegExp => new RegExp(`\\b(?:my|our)${ROLE_AFTER(role)}`, 'i');

/** "Ferni works as a nurse", "Ferni is nervous about his job interview": present, and his. */
const JOB =
  /^\S+\s+(?:\w+ly\s+)?(?:works|is working) (?:as|at|for|in|nights|night shifts|shifts|full-time|part-time)\b|\b(?:his|a) (?:job interview|new job)\b/i;
const OCCUPATION =
  /\bas an?\s+([a-z][\w -]*?)(?=[,.;]|\s+(?:at|in|for|on|with|and|who|since)\b|$)/i;
/** "grew up in Ohio", "just moved to Phoenix", "lives in Denver": not "lived in Japan". */
const HOME =
  /\b(?:grew up in|was born in|is from|comes from|lives in|is living in|moved to)\s+((?:[A-Z][\w-]*\s?)+)/;

/**
 * True when the fact gives him a role, present job or home his biography never names. Only facts
 * whose subject is him count ("Ferni works", not "Ferni's wife works").
 */
export function notInBiography(fact: string, biography: string, personaName = 'Ferni'): boolean {
  if (!biography) return false;
  const subject = escape(personaName);
  const his = new RegExp(`^${subject}\\b(?!'s)(?!\\s+and\\b)`, 'i').test(fact);
  for (const role of ROLES) {
    if ((his && HIS_ROLE(role).test(fact)) || OWNS_ROLE(subject, role).test(fact))
      return !BIO_ROLE(role).test(biography);
  }
  if (!his) return false;
  if (JOB.test(fact)) {
    const job = fact.match(OCCUPATION)?.[1]?.trim();
    return !job || !named(escape(job), biography);
  }
  const place = fact.match(HOME)?.[1]?.trim();
  return place !== undefined && !named(escape(place), biography);
}
