/**
 * The caller's own people and pets, kept out of a persona's life ledger: their
 * names from the caller's memory, and the filter that drops facts naming them.
 * Moved from life-ledger.ts unchanged.
 *
 * @module agents/personas/ledger-caller-names
 */

/** People and pets in the caller's own memory (dynamic_entities), by name. */
export type CallerNames = (userId: string) => Promise<string[]>;

const CALLER_KINDS = /^(person|pet|animal)$/i;
export const firestoreCallerNames: CallerNames = async (userId) => {
  const { getFirestoreDb } = await import('../../utils/firestore-utils.js');
  const db = getFirestoreDb();
  if (!db) return [];
  const snap = await db
    .collection('bogle_users')
    .doc(userId)
    .collection('dynamic_entities')
    .limit(300)
    .get();
  return snap.docs
    .map((d) => d.data() as { name?: unknown; type?: unknown })
    .filter((e) => typeof e.name === 'string' && CALLER_KINDS.test(String(e.type)))
    .map((e) => String(e.name));
};

/**
 * Drop facts that give him one of the caller's own people or pets: 13 of the
 * 348 stored facts on 2026-10-10 were an eval caller's dog Biscuit saved as
 * Ferni's ("Ferni has a pet named Biscuit"). Only names count, not "Dad" or
 * "Cat" (the extractor capitalizes those too), and never the caller or the
 * persona himself ("Fernie").
 */
/** Capitalized but not a name ("Brother", "They"): he can have a brother or a cat of his own. */
const COMMON_NOUN =
  /^(?:(?:my |the |their )?(?:mom|mother|dad|father|parents?|brother|sister|sibling|son|daughter|kids?|child|baby|wife|husband|partner|spouse|boyfriend|girlfriend|friend|best friend|roommate|neighbou?r|boss|manager|coworker|colleague|team|grandma|grandpa|grandmother|grandfather|aunt|uncle|cousin|family|dog|cat|puppy|kitten|pet|bird|fish|doctor|teacher|therapist)|she|he|they|her|him|them|it|we|you|i)$/i;

export function notTheCallers(
  facts: string[],
  callerNames: string[],
  personaName: string
): string[] {
  const own = personaName.toLowerCase().slice(0, 4);
  const names = callerNames.filter(
    (n) =>
      /^[A-Z]/.test(n) &&
      !COMMON_NOUN.test(n) &&
      !/^(user|speaker|me)$/i.test(n) &&
      !n.toLowerCase().startsWith(own)
  );
  if (names.length === 0) return facts;
  const escape = (n: string) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`\\b(?:${names.map(escape).join('|')})\\b`, 'i');
  return facts.filter((f) => !re.test(f));
}
