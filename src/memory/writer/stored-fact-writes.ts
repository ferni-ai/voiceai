/**
 * The one serialiser per fact version for the memory writer: a fact's stored shape,
 * written only once the version's strict parser reads it back (toFactV1 / toClaim), and
 * only if every write in the commit does, so a bad field never leaves half an UPDATE.
 *
 * @module memory/writer/stored-fact-writes
 */
import type { Firestore, Transaction } from '@google-cloud/firestore';
import { factDoc } from '../facts/facts-store.js';
import { toClaim, toFactV1, type FactV1, type OntologyClaim } from '../facts/fact.js';

/** A fact document ready to write: its id and its stored (id-less) shape. */
export interface StoredWrite {
  readonly id: string;
  readonly data: object;
}

const storedV1 = ({ id: _id, ...rest }: FactV1): Omit<FactV1, 'id'> => rest;
const storedV2 = ({ id: _id, ...rest }: OntologyClaim): Omit<OntologyClaim, 'id'> => rest;

/** A v1 fact as stored, or null when toFactV1 would not read it back. */
export function v1Write(f: FactV1): StoredWrite | null {
  const data = storedV1(f);
  return toFactV1(f.id, data) ? { id: f.id, data } : null;
}

/** A v2 claim as stored, or null when toClaim would not read it back. */
export function claimWrite(c: OntologyClaim): StoredWrite | null {
  const data = storedV2(c);
  return toClaim(c.id, data) ? { id: c.id, data } : null;
}

/** Writes every fact in the transaction, or none ('invalid') if any failed to serialise. */
export function commitWrites<T>(
  db: Firestore,
  tx: Transaction,
  uid: string,
  writes: ReadonlyArray<StoredWrite | null>,
  done: T
): T | { ok: false; reason: 'invalid' } {
  if (writes.some((w) => w === null)) return { ok: false, reason: 'invalid' };
  for (const w of writes as readonly StoredWrite[]) tx.set(factDoc(db, uid, w.id), w.data);
  return done;
}
