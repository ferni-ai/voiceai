/**
 * Who is close to the caller, read from their stored facts for the caller card
 * (CALLER_CARD_PEOPLE, off by default: nothing is read). Who may get a card at all is decided
 * before this runs: owner on the line (index.ts), member and MINOR_CARE (load.ts).
 *
 * @module agents/multi-agent/caller-card/people-stored
 */
import { flagOn } from '../../../config/env-flag.js';
import { isPersonaSubject, isSensitiveThread, peopleOf } from '../../../memory/index.js';
import { getFirestoreDb } from '../../../utils/firestore-utils.js';
import { extractedMs, stillTrue, type StoredFact } from './limits-stored.js';
import type { CardPerson } from './types.js';

/** Keys that state who someone is to the caller: found however old (Firestore: 30 at most). */
const RELATION_KEYS = [
  ...['relation', 'relationship', 'relation to user', 'relation_to_user', 'relationship to user'],
  ...['relationship_to_user', 'relationship to speaker', 'relationship_to_speaker'],
  ...['wife', 'husband', 'spouse', 'partner', 'girlfriend', 'boyfriend', 'mother', 'mom'],
  ...['father', 'dad', 'sister', 'brother', 'daughter', 'son', 'best friend', 'best_friend'],
];
const MAX_PEOPLE = 5;

const lower = (x: unknown): string => String(x ?? '').toLowerCase();
const words = (text: string): string => ` ${text.replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim()} `;
/** By first name, as facts use it ("Priya's surgery" for Priya Shah); "Ana" is not in "banana". */
const about = (facts: readonly StoredFact[], name: string): StoredFact[] => {
  const first = words(
    name
      .toLowerCase()
      .replace(/^(?:dr|mrs?|ms)\.? /, '')
      .split(' ')[0]
  );
  return facts.filter((f) => words(`${lower(f.entityName)} ${lower(f.value)}`).includes(first));
};
/** "ex-wife", "former boss", "late husband": not who they are to the caller now. */
const isFormer = (facts: readonly StoredFact[], relation: string): boolean => {
  const former = new RegExp(`\\b(?:ex|former|late|used to be)[\\s-]+(?:\\w+ )?${relation}\\b`);
  return facts.some((f) => former.test(`${lower(f.key)} ${lower(f.value)}`.replace(/_/g, ' ')));
};

/** People with a clearly stated relation (peopleOf: never guessed), last mentioned first. */
function closePeople(facts: readonly StoredFact[]): CardPerson[] {
  const said = facts.map((f) => ({
    entity: String(f.entityName ?? ''),
    key: String(f.key ?? ''),
    value: String(f.value ?? ''),
    confidence: 1,
  }));
  const found = peopleOf(said).filter(
    // A therapist or doctor is private in itself, and recall knows them when they come up
    (p) =>
      !isPersonaSubject(p.name, p.relation) &&
      !isSensitiveThread(p.relation) &&
      !isFormer(about(facts, p.name), p.relation)
  );
  return found
    .filter(
      // "Priya" beside "Priya Shah", both the sister: one person
      (p) => !found.some((q) => q.relation === p.relation && q.name.startsWith(`${p.name} `))
    )
    .map(({ name, relation }): CardPerson => {
      const theirs = about(facts, name);
      const last = Math.max(0, ...theirs.map(extractedMs));
      return {
        name,
        relation,
        lastMentioned: last > 0 ? new Date(last).toISOString() : null,
        sensitive: theirs.some((f) => isSensitiveThread(`${lower(f.key)} ${lower(f.value)}`)),
      };
    })
    .sort((a, b) => (b.lastMentioned ?? '').localeCompare(a.lastMentioned ?? ''))
    .slice(0, MAX_PEOPLE);
}

/** From their live facts: relations by key at any age, and the newest facts recall reads. */
export async function peopleStored(
  userId: string,
  newestFacts: (userId: string) => Promise<StoredFact[]>
): Promise<CardPerson[]> {
  const db = getFirestoreDb();
  // PERSON_MODEL_READ puts its own people in the prompt: never two lists (spec §6)
  if (!db || !flagOn('CALLER_CARD_PEOPLE') || flagOn('PERSON_MODEL_READ')) return [];
  const [byKey, newest] = await Promise.all([
    db
      .collection(`bogle_users/${userId}/dynamic_facts`)
      .where('key', 'in', RELATION_KEYS)
      .limit(200)
      .get(),
    newestFacts(userId),
  ]);
  const live = [...byKey.docs.map((d): StoredFact => d.data()), ...newest]
    .filter(stillTrue)
    .sort((a, b) => extractedMs(b) - extractedMs(a));
  return closePeople(live);
}
