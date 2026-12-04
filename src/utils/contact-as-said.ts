/**
 * CONTACT_NAME_AS_SAID (#4471): how the person Ferni phones for a user is said,
 * to them and to the user. A contact is saved however the user typed it, so the
 * saved name can be who they are to the user ("my mom", "Mom"), not a name.
 *
 * Prod, 2026-11 (lane 28 audit): the 2026-10-18 fix stopped the opener's "Hi mom",
 * but the call script still said "Hi my mom!", the prompt "Thanks, my mom. Bye!",
 * and the user heard "I got my mom's voicemail".
 *
 * - To them (calleeWords): the name in what was saved, the first name on a
 *   personal call ("Hi Linda!"); with no name, a question ("Hi, is this Sam's mom?").
 * - To the user (inOwnerWords): in their words, "your mom", never "my mom" back.
 *
 * Ferni's crisis and money lines (services/outreach/caller-text.ts) and their
 * screens match the saved name as given, so those keep it: only Ferni's own
 * sentences use these.
 *
 * Here, below the tools and outreach, so the call script, the prompt and every
 * report line say a person the same way.
 *
 * @module utils/contact-as-said
 */

import { flagOn, type Env } from '../config/env-flag.js';
import { nameAndRelation, sayableFirstName } from './ferni-intro.js';

function contactNameAsSaidOn(env: Env): boolean {
  return flagOn('CONTACT_NAME_AS_SAID', env);
}

/** The contact as the owner would say it back: "my mom" (their words) becomes "your mom". */
export function contactForOwner(name: string): string {
  return name.trim().replace(/^my\s+/i, 'your ');
}

/**
 * A saved name read with whoever it belongs to as the possessor, by the one parser
 * (nameAndRelation): "Sam's mom" on Sam's call is his mom (as ON_BEHALF_FULL_CONTEXT
 * reads it), and "Jake's mom" or "Linda's husband" is someone else's relative, never a
 * name. "Jake's plumber" and a bare "Jake's" have no relation word: read as before.
 */
function savedAs(
  saved: string,
  requester: string
): { name?: string; relation?: string; whose: string } {
  const own = nameAndRelation(saved, requester);
  const other = own.relation ? undefined : own.name?.match(/^(\S.*?)['’]s\s/)?.[1];
  const theirs = other ? nameAndRelation(saved, other) : undefined;
  return theirs?.relation && other ? { ...theirs, whose: other } : { ...own, whose: requester };
}

/**
 * The person on the line, as the call's script and prompt say them; undefined with
 * CONTACT_NAME_AS_SAID off (the caller keeps main's words). `name` is the name to say
 * to them, when there is one (the first name on a personal call); `called` is who the
 * call is to in Ferni's prompt ("Linda", or "Sam's mom"); `hello` is the greeting.
 * "my landlord", "Sam's mom" and "Jake's mom" say who they are, never a name to greet:
 * "Hi, is this Jake's mom?", or "Hi Carol!" for "Jake's mom (Carol)".
 */
export function calleeWords(
  saved: string,
  requester: string,
  personal: boolean,
  env: Env = process.env
): { name?: string; called: string; hello: string } | undefined {
  if (!contactNameAsSaidOn(env)) return undefined;
  const parsed = savedAs(saved, requester);
  const mine = parsed.name?.match(/^my\s+(.+)$/i)?.[1];
  const name = mine ? undefined : parsed.name;
  if (name) {
    const said = personal ? sayableFirstName(name) : name;
    return { name: said, called: name, hello: `Hi ${said}!` };
  }
  const relation = parsed.relation ?? mine;
  if (!relation) return { called: saved, hello: 'Hi!' };
  const whose = `${parsed.whose}'s ${relation}`;
  return { called: whose, hello: `Hi, is this ${whose}?` };
}

/**
 * The person a call reached, as Ferni's own report lines say them to the user:
 * "your mom" for a contact saved as "my mom", "Mom" or "Mom (Linda)", and for
 * "Sam's mom" when Sam is the `requester`; the name for "Linda", and "Jake's mom" as
 * saved (someone else's mom). Saying it twice changes nothing ("your mom" stays "your
 * mom"), so a line given these words may run it again. Off: as given.
 */
export function inOwnerWords(name: string, env: Env = process.env, requester?: string): string {
  if (!contactNameAsSaidOn(env)) return name;
  const parsed = nameAndRelation(name, requester);
  if (parsed.relation) return `your ${parsed.relation}`;
  return contactForOwner(parsed.name ?? name);
}

/** inOwnerWords at the start of a sentence: "Your mom didn't pick up." Off: as given. */
export function startingInOwnerWords(
  name: string,
  env: Env = process.env,
  requester?: string
): string {
  if (!contactNameAsSaidOn(env)) return name;
  const said = inOwnerWords(name, env, requester);
  return `${said.charAt(0).toUpperCase()}${said.slice(1)}`;
}

/** The contact with its name in the requester's words, for sentence builders (inOwnerWords). */
export function ownerContact<C extends { name: string }>(contact: C, requester?: string): C {
  return { ...contact, name: inOwnerWords(contact.name, process.env, requester) };
}
