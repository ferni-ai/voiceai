/**
 * An on-behalf call's type (personal, business, emergency), its HIPAA handling,
 * and its script (healthcare, restaurant, business, personal).
 *
 * CALL_TYPE_STATED_URGENCY on: one classifier (classifyCall) decides the type
 * and the script, so the opener, the compliance text, HIPAA and the script
 * (scripts/index.ts selectScript) always agree. Urgency is what the model
 * stated (callOnBehalf's `urgent`). A caller that states nothing (the
 * backgroundCall executor, text chat) gets a whole-word read of the purpose
 * that skips a negated word, so "her car broke down, it's urgent" is still an
 * emergency and "tell mom it's not urgent" stays a warm personal call. The
 * relationship is matched by whole
 * word, so "son" is not inside "person", and a "family doctor" is a healthcare
 * call with its HIPAA handling, urgent or not.
 *
 * Off: inferCallType and callKindOf decide exactly as main did, and
 * selectScript keeps its own lists.
 *
 * @module tools/domains/telephony/call-type
 */

import { flagOn, type Env } from '../../../config/env-flag.js';
import { FAMILY_WORDS } from '../../../utils/family-words.js';
import type { CallScriptType, CallType, ResolvedContact } from './types.js';

export function callTypeStated(env: Env = process.env): boolean {
  return flagOn('CALL_TYPE_STATED_URGENCY', env);
}

// Checked in this order: a "family doctor" is healthcare, a "son's lawyer" is business.
const HEALTHCARE = [
  'doctor',
  'dr',
  'physician',
  'dentist',
  'therapist',
  'psychiatrist',
  'psychologist',
  'pharmacy',
  'pharmacist',
  'clinic',
  'hospital',
  'medical',
  'healthcare',
  'nurse',
  'specialist',
];
const RESTAURANT = [
  'restaurant',
  'cafe',
  'diner',
  'bistro',
  'eatery',
  'pizzeria',
  'steakhouse',
  'sushi',
  'bar',
  'grill',
  'kitchen',
  'food',
];
const BUSINESS = ['lawyer', 'accountant', 'bank', 'office', 'company', 'service', 'business'];
// Whole words, so the compounds the old substring match caught ("girlfriend") are listed.
const PERSONAL = [
  ...FAMILY_WORDS,
  ...`stepson stepdaughter godmother godfather children relative partner fiance fiancee
   girlfriend boyfriend friend neighbor neighbour roommate`.split(/\s+/),
];
/**
 * What a call to someone saved with no relationship asks that makes it a restaurant
 * call. Phrases, not a bare "order": "tell Linda the order of the slides" books nothing.
 */
const RESTAURANT_ASKS = [
  'reservation',
  'takeout',
  'take out',
  'table for',
  'book a table',
  'reserve a table',
  'place an order',
  'order a',
  'order an',
  'order some',
  'order food',
];

/** The text's words, lower case, one space apart and padded: " family doctor ". */
const wordsOf = (text: string): string =>
  ` ${text
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
    .join(' ')} `;

/** Whether the text holds one of the words or phrases as whole words; a plural "s" counts. */
function holds(text: string, phrases: readonly string[]): boolean {
  const words = wordsOf(text);
  return phrases.some((p) => words.includes(` ${p} `) || words.includes(` ${p}s `));
}

function scriptOf(contact: ResolvedContact, purpose: string): CallScriptType {
  const relationship = contact.relationship?.trim() ?? '';
  if (holds(relationship, HEALTHCARE)) return 'healthcare';
  if (holds(relationship, RESTAURANT)) return 'restaurant';
  if (holds(relationship, BUSINESS)) return 'business';
  if (holds(relationship, PERSONAL)) return 'personal';
  if (relationship) return 'business'; // a role no list knows: a plumber, a personal trainer
  // Saved by name alone ("Olive Garden", "Linda"): a person, unless they ask for a table or a
  // company is saved.
  if (holds(purpose, RESTAURANT_ASKS)) return 'restaurant';
  return contact.company ? 'business' : 'personal';
}

const URGENT_WORDS = new Set(['urgent', 'urgently', 'emergency', 'emergencies', 'asap']);
// "isn't" and "don't" split into "isn" + "t".
const NEGATORS = new Set('not no never nothing without non t isnt wasnt dont doesnt'.split(' '));

/** Whether a negator is one of the three words before words[i]. */
const negatedAt = (words: string[], i: number): boolean =>
  words.slice(Math.max(0, i - 3), i).some((b) => NEGATORS.has(b));

/**
 * Whether the purpose says the call is urgent: an urgent word, as a whole word,
 * with no negator in the three words before it in its clause. "No, it's urgent"
 * is urgent; "not urgent", "no emergency", "isn't urgent", "nothing urgent" are not.
 */
function saysUrgent(purpose: string): boolean {
  return purpose
    .toLowerCase()
    .split(/[,.;:!?]+/)
    .some((clause) => {
      const words = clause.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
      return words.some((w, i) => URGENT_WORDS.has(w) && !negatedAt(words, i));
    });
}

/**
 * CALL_TYPE_STATED_URGENCY: the one type and script for a call. Emergency when
 * urgent is true; never when it is false; when the caller couldn't say
 * (undefined), when the purpose says so (saysUrgent). Otherwise a personal
 * script is a personal call and every other script a business call.
 */
export function classifyCall(
  contact: ResolvedContact,
  purpose: string,
  urgent?: boolean
): { callType: CallType; script: CallScriptType } {
  const script = scriptOf(contact, purpose);
  if (urgent ?? saysUrgent(purpose)) return { callType: 'emergency', script };
  return { callType: script === 'personal' ? 'personal' : 'business', script };
}

/**
 * The call's type. Flag on: classifyCall, with urgency as stated, or read from
 * the purpose when the caller can't state it (undefined). Off: main's substring
 * guess ("urgent" anywhere in the purpose, "not urgent" too, is an emergency).
 */
export function inferCallType(
  contact: ResolvedContact,
  purpose: string,
  urgent?: boolean,
  env: Env = process.env
): CallType {
  if (callTypeStated(env)) return classifyCall(contact, purpose, urgent).callType;
  const relationship = (contact.relationship || '').toLowerCase();
  const purposeLower = purpose.toLowerCase();

  // Emergency keywords
  if (purposeLower.includes('emergency') || purposeLower.includes('urgent')) {
    return 'emergency';
  }

  // Personal relationships
  const personalKeywords = [
    'mom',
    'mother',
    'dad',
    'father',
    'parent',
    'grandma',
    'grandmother',
    'grandpa',
    'grandfather',
    'sister',
    'brother',
    'sibling',
    'wife',
    'husband',
    'partner',
    'spouse',
    'son',
    'daughter',
    'child',
    'friend',
    'family',
  ];

  if (personalKeywords.some((kw) => relationship.includes(kw))) {
    return 'personal';
  }

  // Business relationships
  const businessKeywords = [
    'doctor',
    'dentist',
    'therapist',
    'lawyer',
    'accountant',
    'restaurant',
    'bank',
    'office',
    'company',
    'service',
    'pharmacy',
    'clinic',
    'hospital',
  ];

  if (businessKeywords.some((kw) => relationship.includes(kw))) {
    return 'business';
  }

  // Default to business if we have a company
  if (contact.company) {
    return 'business';
  }

  return 'personal';
}

/**
 * callOnBehalf's call type and whether it takes the HIPAA handling. Flag on:
 * every healthcare call does, an urgent one too. Off: main's rule, a business
 * call whose relationship holds one of six healthcare words.
 */
export function callKindOf(
  contact: ResolvedContact,
  purpose: string,
  urgent?: boolean,
  env: Env = process.env
): { callType: CallType; requiresHIPAA: boolean } {
  const callType = inferCallType(contact, purpose, urgent, env);
  const requiresHIPAA = callTypeStated(env)
    ? classifyCall(contact, purpose).script === 'healthcare'
    : callType === 'business' &&
      ['doctor', 'dentist', 'therapist', 'pharmacy', 'clinic', 'hospital'].some((kw) =>
        (contact.relationship || '').toLowerCase().includes(kw)
      );
  return { callType, requiresHIPAA };
}
