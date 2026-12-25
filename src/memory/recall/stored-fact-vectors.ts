/**
 * Stored fact vectors for semantic recall (RECALL_VECTOR_INDEX=on, with SEMANTIC_RECALL).
 *
 * Semantic recall embedded every loaded fact at call start, and only the newest
 * 300 facts are loaded, so an older one could never be recalled. With this on,
 * the fact writer stores each fact's vector beside it (dynamic/fact-embeddings.ts),
 * the call's index uses those and embeds only facts without one, and each turn's
 * embedding also asks the store for the nearest stored facts, however old.
 *
 * A fact found that way goes through loadRecallSnapshot's own filters (forgotten
 * topics, forgotten or corrected facts, low confidence, supersession) with the
 * forgotten topics the call started with, before it can be recalled. Until those
 * topics have been read, or when they can't be, nothing is found. With
 * REMEMBER_TO_RECALL, MEMORY_TOOLS_HONEST or FORGET_EVERY_READER on, topics forgotten in this process
 * since count too: a fact remembered while a forget was reading lands unmarked.
 *
 * With MEMORY_ONE_STORE=on a vector found is answered with what the one store holds for that
 * document now (one-store-vectors.ts), so a retired fact is never found by meaning.
 *
 * @module memory/recall/stored-fact-vectors
 */

import { flagOn } from '../../config/env-flag.js';
import { withTimeout } from '../../utils/async.js';
import { createLogger } from '../../utils/safe-logger.js';
import type { FactVectorStore } from '../ports/fact-vector-store.js';
import {
  factId,
  loadRecallSnapshot,
  type RecallFact,
  type RecallSnapshot,
  type RecallStore,
} from './session-recall.js';
import { forgetEveryReaderEnabled } from './forget-every-reader.js';
import {
  memoryOneStoreMode,
  oneStoreWholeRecallOn,
  type RawCanonicalFactDoc,
} from './one-store-reader.js';
import { claimsBySourceDoc, currentFactOf } from './one-store-vectors.js';
import { forgottenInProcess } from './forget.js';
import { defaultEmbeddingModel, type NearestItems, type RecallItem } from './semantic-recall.js';

const log = createLogger({ module: 'StoredFactVectors' });

export function recallVectorIndexEnabled(
  env: Record<string, string | undefined> = process.env
): boolean {
  return flagOn('RECALL_VECTOR_INDEX', env);
}

/** The Vertex task type a stored fact is embedded with: a memory, not a question. */
export const EMBEDDING_TASK = 'RETRIEVAL_DOCUMENT';
/** The dynamic_facts vector index's size (firestore.indexes.json): text-embedding-005. */
export const FACT_VECTOR_DIMENSION = 768;
/** Stored facts asked for per turn, and how long a search may take before it is dropped. */
export const NEAREST_K = 8;
/** Facts embedded for the semantic index when the snapshot holds the whole store. */
const EMBEDDED_FACTS = 300;
export const NEAREST_TIMEOUT_MS = 1500;

/** The store, with the nearest stored facts to a vector (recall-firestore-store.ts). */
export interface VectorRecallStore extends RecallStore {
  nearest?: (
    userId: string,
    queryVector: number[],
    k: number
  ) => Promise<Array<Record<string, unknown>>>;
  /** The one store's own vectors (ONE_STORE_VECTORS); undefined without a database. */
  factVectors?: () => FactVectorStore | undefined;
}

/** A fact as one line to embed: "Biscuit breed: golden retriever". */
export function factText(
  f: Pick<RecallFact, 'entity' | 'key' | 'value'>,
  userName?: string
): string {
  const subject = /^(speaker|user|me)$/i.test(f.entity) ? userName || 'they' : f.entity;
  return `${subject} ${f.key.replace(/_/g, ' ')}: ${f.value}`;
}

/** A stored dynamic_facts document's text to embed, as recall reads its fields. */
export function storedFactText(d: Record<string, unknown>): string {
  return factText({
    entity: String(d.entityName ?? ''),
    key: String(d.key ?? ''),
    value: String(d.value ?? ''),
  });
}

/** A stored vector as numbers: a Firestore VectorValue (toArray) or a plain array. */
export function vectorOf(raw: unknown): number[] | undefined {
  const toArray = (raw as { toArray?: unknown } | null)?.toArray;
  const v: unknown = Array.isArray(raw)
    ? raw
    : typeof toArray === 'function'
      ? toArray.call(raw)
      : undefined;
  return Array.isArray(v) && v.length > 0 && v.every((x) => typeof x === 'number') ? v : undefined;
}

export interface StoredVectors {
  /** The store to load the snapshot from: it notes stored vectors and the forgotten topics. */
  store: RecallStore;
  /** For the index: the nearest stored facts that pass recall's filters, with their vectors. */
  nearest: NearestItems;
  /** The snapshot plus the facts found so far, for recallForTurn. */
  pool: (snapshot: RecallSnapshot) => RecallSnapshot;
  /** The stored vector embedded from exactly this text by the current model, if any. */
  vectorFor: (text: string) => number[] | undefined;
}

/** What the index embeds for these facts, with a stored vector wherever one matches. */
export function factItems(
  facts: RecallFact[],
  userName: string | undefined,
  stored?: StoredVectors
): RecallItem[] {
  // ONE_STORE_WHOLE_RECALL: the snapshot can hold 2,000 facts; only the newest 300 are
  // embedded for the semantic index (as before), the rest stay reachable by word match
  const embedded = oneStoreWholeRecallOn() ? facts.slice(0, EMBEDDED_FACTS) : facts;
  return embedded.map((f) => {
    // Stored as written, without the caller's name: a fact about them reads "they ...".
    const vector = stored?.vectorFor(factText(f));
    const item = { id: factId(f), text: factText(f, userName) };
    return vector ? { ...item, vector } : item;
  });
}

/** Topics forgotten during the call count in the search (see the module comment). */
const inCallForgets = (): boolean =>
  flagOn('REMEMBER_TO_RECALL') || flagOn('MEMORY_TOOLS_HONEST') || forgetEveryReaderEnabled();

export function createStoredVectors(
  base: VectorRecallStore,
  userId: string,
  model: Promise<string> = defaultEmbeddingModel()
): StoredVectors {
  const byText = new Map<string, number[]>();
  // [] when the store has no forget list, as loadRecallSnapshot reads it; null until read.
  const forget = base.forgotten;
  let topics: string[] | null = forget ? null : [];
  const found: RecallFact[] = [];
  // One query at a time: a timed-out one still holds this until Firestore answers.
  let querying = false;
  // MEMORY_ONE_STORE=on: the claims this call loaded, by the document each came from.
  let claims: ReturnType<typeof claimsBySourceDoc> | undefined;
  let pooled: { from: RecallSnapshot; count: number; to: RecallSnapshot } | undefined;
  const modelName = model.catch((error: unknown) => {
    log.warn({ error: String(error) }, 'Embedding model unknown: stored vectors unused');
    return null;
  });

  const vectorsOf = async (
    docs: Array<Record<string, unknown>>
  ): Promise<Map<string, number[]>> => {
    const name = await modelName;
    const out = new Map<string, number[]>();
    for (const d of docs) {
      const mine = d.embeddingModel === name && d.embeddingTask === EMBEDDING_TASK;
      const v = mine ? vectorOf(d.embedding) : undefined;
      if (v?.length === FACT_VECTOR_DIMENSION) out.set(storedFactText(d), v);
    }
    return out;
  };

  /** The call's claims, noting the newest stored vectors under the text each claim reads as. */
  const loadClaims = async (u: string): Promise<RawCanonicalFactDoc[]> => {
    // Shadow only counts the claims: the old documents are not read a second time for them
    if (memoryOneStoreMode() !== 'on') return base.canonicalFacts!(u);
    const [raw, docs] = await Promise.all([
      base.canonicalFacts!(u),
      base.facts(u).catch((error: unknown) => {
        log.warn({ error: String(error) }, 'Stored vectors not read: facts embedded afresh');
        return [];
      }),
    ]);
    const byDoc = claimsBySourceDoc(raw);
    claims = byDoc;
    for (const d of docs) {
      const vector = (await vectorsOf([d])).get(storedFactText(d));
      const fact = vector && currentFactOf(d, byDoc, []);
      if (fact) byText.set(factText(fact), vector);
    }
    return raw;
  };

  /** Facts found by meaning, as recall may use them, each with its vector. */
  const usable = async (
    docs: Array<Record<string, unknown>>,
    forgotten: string[]
  ): Promise<Array<{ fact: RecallFact; vector: number[] }>> => {
    const vectors = await vectorsOf(docs);
    if (claims) {
      const byDoc = claims;
      return docs.flatMap((d) => {
        const vector = vectors.get(storedFactText(d));
        const fact = vector && currentFactOf(d, byDoc, forgotten);
        return fact ? [{ fact, vector }] : [];
      });
    }
    // The same filters as the call's snapshot, with the topics it was loaded with.
    const { facts } = await loadRecallSnapshot(
      { facts: async () => docs, summaries: async () => [], forgotten: async () => forgotten },
      userId
    );
    return facts.flatMap((fact) => {
      const vector = vectors.get(factText(fact));
      return vector ? [{ fact, vector }] : [];
    });
  };

  return {
    store: {
      async facts(u) {
        const docs = await base.facts(u);
        for (const [text, v] of await vectorsOf(docs)) byText.set(text, v);
        return docs;
      },
      summaries: async (u) => base.summaries(u),
      ...(base.canonicalFacts && { canonicalFacts: loadClaims }),
      ...(forget && { forgotten: async (u: string) => (topics = await forget.call(base, u)) }),
    },
    async nearest(queryVector) {
      const forgotten = topics;
      if (!base.nearest || forgotten === null || querying) return [];
      querying = true;
      const query = base.nearest(userId, queryVector, NEAREST_K).finally(() => {
        querying = false;
      });
      const docs = await withTimeout(query, NEAREST_TIMEOUT_MS, 'Nearest facts');
      const now = inCallForgets() ? [...forgotten, ...forgottenInProcess(userId)] : forgotten;
      const known = new Set(found.map(factId));
      const items: RecallItem[] = [];
      for (const { fact, vector } of await usable(docs, now)) {
        if (known.has(factId(fact))) continue;
        known.add(factId(fact));
        found.push(fact);
        items.push({ id: factId(fact), text: factText(fact), vector });
      }
      return items;
    },
    pool(snapshot) {
      if (found.length === 0) return snapshot;
      if (pooled?.from !== snapshot || pooled.count !== found.length) {
        const ids = new Set(snapshot.facts.map(factId));
        const more = found.filter((f) => !ids.has(factId(f)));
        pooled = {
          from: snapshot,
          count: found.length,
          to: { ...snapshot, facts: [...snapshot.facts, ...more] },
        };
      }
      return pooled.to;
    },
    vectorFor: (text) => byText.get(text),
  };
}
