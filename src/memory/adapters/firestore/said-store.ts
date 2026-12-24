/**
 * Earlier calls and their search index (RECALL_EVERY_CALL). The calls are
 * bogle_users/{uid}/conversations and their turns; the index is
 * bogle_users/{uid}/said_index, one document a call.
 *
 * @module memory/adapters/firestore/said-store
 */
import type { DocumentData, Firestore, QueryDocumentSnapshot } from '@google-cloud/firestore';
import { isErasedOrErasing } from '../../../utils/erasing-mark.js';
import type { IndexedCall, PassagePlace, SaidStore, SaidTurn } from '../../ports/said-store.js';

/** A call this short is a test or a hang-up. */
const MIN_TURNS = 4;
const CALLS = 500;
/** Indexed calls per read: a few usually hold all the passages a search uses. */
const PAGE = 50;
/** Kept well under Firestore's 1 MB a document. */
const PASSAGES_A_CALL = 800;

function millis(v: unknown): number {
  const at = v as { toDate?: () => Date } | undefined;
  return typeof at?.toDate === 'function' ? at.toDate().getTime() : Date.parse(String(v));
}

function turnOf(id: string, d: DocumentData | undefined): SaidTurn | undefined {
  if (typeof d?.content !== 'string') return undefined;
  if (d.role !== 'user' && d.role !== 'assistant') return undefined;
  return { id, who: d.role === 'user' ? 'caller' : 'ferni', text: d.content };
}

function indexedCallOf(doc: QueryDocumentSnapshot): IndexedCall[] {
  const { at, model, topics, places, vectors } = doc.data();
  if (!Array.isArray(places) || !(vectors instanceof Uint8Array)) return [];
  const size = places.length > 0 ? vectors.length / places.length : 0;
  const all = Int8Array.from(vectors);
  return [
    {
      id: doc.id,
      at: String(at),
      model: String(model),
      topics: Number(topics),
      places: places as PassagePlace[],
      vectors: places.map((_, i) => all.subarray(i * size, (i + 1) * size)),
    },
  ];
}

/** utils/firestore-utils.ts's, given by the caller: memory doesn't import the platform layer. */
type Clean = <T>(doc: T) => T;

export function firestoreSaidStore(db: Firestore, cleanForFirestore: Clean): SaidStore {
  const person = (userId: string) => db.collection('bogle_users').doc(userId);
  const calls = (userId: string) => person(userId).collection('conversations');
  const index = (userId: string) => person(userId).collection('said_index');
  return {
    async indexed(userId, enough) {
      const newest = index(userId).orderBy('at', 'desc').limit(PAGE);
      const out: IndexedCall[] = [];
      let passages = 0;
      let page = newest;
      for (let read = 0; read < CALLS && passages < enough; read += PAGE) {
        // eslint-disable-next-line no-await-in-loop -- each page starts after the previous one
        const { docs } = await page.get();
        for (const call of docs.flatMap(indexedCallOf)) {
          out.push(call);
          passages += call.places.length;
        }
        if (docs.length < PAGE) break;
        page = newest.startAfter(docs[docs.length - 1]);
      }
      return out;
    },
    async callIds(userId, before) {
      const snap = await calls(userId)
        .where('startedAt', '<', before)
        .orderBy('startedAt', 'desc')
        .limit(CALLS)
        .select('turnCount')
        .get();
      return snap.docs
        .filter((d) => {
          const n: unknown = d.data().turnCount;
          return typeof n !== 'number' || n >= MIN_TURNS;
        })
        .map((d) => d.id);
    },
    async call(userId, callId) {
      const ref = calls(userId).doc(callId);
      const [doc, turns] = await Promise.all([ref.get(), ref.collection('turns').get()]);
      const started = millis(doc.data()?.startedAt);
      if (Number.isNaN(started)) return undefined;
      return {
        id: callId,
        at: new Date(started).toISOString(),
        turns: turns.docs
          .map((t) => ({ at: millis(t.data().timestamp), turn: turnOf(t.id, t.data()) }))
          .sort((a, b) => a.at - b.at)
          .flatMap((t) => t.turn ?? []),
      };
    },
    async turn(userId, callId, turnId) {
      const doc = await calls(userId).doc(callId).collection('turns').doc(turnId).get();
      return turnOf(turnId, doc.data());
    },
    async save(userId, call) {
      const places = call.places.slice(0, PASSAGES_A_CALL);
      const vectors = Buffer.concat(
        call.vectors.slice(0, PASSAGES_A_CALL).map((v) => Buffer.from(v))
      );
      await db.runTransaction(async (tx) => {
        // Read in the transaction, so an erase that starts now is never written over
        if (isErasedOrErasing(await tx.get(person(userId)))) return;
        const { at, model, topics } = call;
        // The bytes stay out of the cleaning, which would turn them into a plain object
        const doc = { ...cleanForFirestore({ at, model, topics, places }), vectors };
        tx.set(index(userId).doc(call.id), doc);
      });
    },
    async remove(userId, callId) {
      await index(userId).doc(callId).delete();
    },
  };
}
