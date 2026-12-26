/**
 * The stored facts a new one is compared with, whichever extractor named the person.
 *
 * Two extractors write to the one store and name one person differently: dynamic_facts gives
 * `entity:nadia`, world_facts gives `person:nadia`. Compared by the exact key, a move the second
 * one hears leaves the first one's old city current, and recall can say either. With
 * FACT_ONE_PERSON=on both keys are read. Nothing stored is renamed: every reader already drops
 * the prefix (one-store-reader.ts, canonical-fact-read.ts).
 *
 * Two people, or a friend and a dog, can share a name: when each key has a stated relation to
 * the caller and none is shared, they stay apart.
 *
 * @module memory/writer/same-person-peers
 */
import type { Firestore, QueryDocumentSnapshot, Transaction } from '@google-cloud/firestore';
import { flagOn, type Env } from '../../config/env-flag.js';
import { normalizeName, relationOf } from '../domain/person-key.js';
import type { FactAttribute } from '../facts/fact.js';
import { factsQuery, parseFacts } from '../facts/facts-store.js';

/** A new fact, as far as finding its peers goes. */
interface NewFact {
  readonly subjectId: string;
  readonly attribute: FactAttribute;
  readonly value: string;
  readonly relationship?: string | null;
}

/** Every key one person may be stored under: person:alex and entity:alex, the given one first. */
export function samePersonKeys(subjectId: string): string[] {
  const slug = subjectId.replace(/^\w+:/, '');
  return [...new Set([subjectId, `person:${slug}`, `entity:${slug}`])];
}

/** The key the other extractor gives this person, or undefined for the caller, a place, ... */
const otherKey = (subjectId: string): string | undefined =>
  /^(?:person|entity):/.test(subjectId) ? samePersonKeys(subjectId)[1] : undefined;

const relationKey = (said: string): string => relationOf(said) ?? normalizeName(said);

/** The stored facts for this fact's person and attribute, read in the write's transaction. */
export async function samePersonPeers(
  db: Firestore,
  tx: Transaction,
  uid: string,
  p: NewFact,
  env: Env
): Promise<QueryDocumentSnapshot[]> {
  const under = async (subjectId: string, attribute: FactAttribute) =>
    (await tx.get(factsQuery(db, uid, subjectId, attribute))).docs;
  const own = await under(p.subjectId, p.attribute);
  const other = flagOn('FACT_ONE_PERSON', env) ? otherKey(p.subjectId) : undefined;
  if (!other) return own;
  const theirs = await under(other, p.attribute);
  if (theirs.length === 0) return own;

  const relations = async (subjectId: string): Promise<string[]> =>
    parseFacts(uid, await under(subjectId, 'relation'))
      // An ended one counts (a boyfriend who is now the husband); a denied one is forgotten
      .filter((f) => f.forgottenAt === null)
      .map((f) => relationKey(f.value));
  const stated = p.relationship ?? (p.attribute === 'relation' ? p.value : null);
  const mine = stated ? [relationKey(stated)] : await relations(p.subjectId);
  const onFile = await relations(other);
  const apart = mine.length > 0 && onFile.length > 0 && !mine.some((r) => onFile.includes(r));
  return apart ? own : [...own, ...theirs];
}
