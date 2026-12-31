/**
 * What someone can't have, read from their stored facts for the caller card
 * (CALLER_CARD_CANT_HAVE, off by default: nothing is read). Who may get a card at all is
 * decided before this runs: owner on the line (index.ts), member and MINOR_CARE (load.ts).
 *
 * @module agents/multi-agent/caller-card/limits-stored
 */
import { flagOn } from '../../../config/env-flag.js';
import { cantHaveLines } from '../../../memory/domain/index.js';
import { isPersonaSubject } from '../../../memory/index.js';
import { getFirestoreDb } from '../../../utils/firestore-utils.js';

export type StoredFact = Record<string, unknown>;

/** When a stored fact was extracted, 0 when unknown: newest first is b - a. */
export const extractedMs = (f: { extractedAt?: unknown }): number =>
  Date.parse(String(f.extractedAt)) || 0;

/** Not replaced, forgotten, corrected or over ("was vegan until spring"). */
export const stillTrue = (f: StoredFact): boolean =>
  f.validityState !== 'past' && ![f.supersededAt, f.forgottenAt, f.correctedAt].some(Boolean);

/** Keys the extractors give an allergy or a food rule: found however old (Firestore: 30 at most). */
const LIMIT_KEYS = [
  ...['allergy', 'allergies', 'allergic to', 'allergic_to', 'food allergy', 'food allergies'],
  ...['food_allergy', 'food_allergies', 'has allergy', 'intolerance', 'intolerances'],
  ...['food intolerance', 'lactose intolerance', 'gluten intolerance', 'diet', 'dietary'],
  ...['dietary restriction', 'dietary restrictions', 'dietary_restriction', 'dietary_restrictions'],
  ...['dietary preference', 'dietary preferences', 'food restriction', 'food restrictions'],
  ...['cannot eat', "can't eat", 'health', 'health condition', 'medical condition', 'condition'],
];
const MAX_LIMITS = 6;

/** Their live facts that say what someone can't have, newest first: by key at any age, and by
 * wording among the newest facts recall reads. */
export async function limitsStored(
  userId: string,
  newestFacts: (userId: string) => Promise<StoredFact[]>
): Promise<string[]> {
  const db = getFirestoreDb();
  if (!db || !flagOn('CALLER_CARD_CANT_HAVE')) return [];
  const [byKey, newest] = await Promise.all([
    db
      .collection(`bogle_users/${userId}/dynamic_facts`)
      .where('key', 'in', LIMIT_KEYS)
      .limit(200)
      .get(),
    newestFacts(userId),
  ]);
  const live = [...byKey.docs.map((d) => d.data()), ...newest]
    .filter(stillTrue)
    .sort((a, b) => extractedMs(b) - extractedMs(a))
    .map((f) => ({
      entity: String(f.entityName ?? ''),
      key: String(f.key ?? ''),
      value: String(f.value ?? ''),
    }))
    .filter((f) => !isPersonaSubject(f.entity));
  return cantHaveLines(live).slice(0, MAX_LIMITS);
}
