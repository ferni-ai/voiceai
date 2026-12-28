/**
 * What a call's semantic index is built from: vectors stored beside the old facts
 * (RECALL_VECTOR_INDEX, stored-fact-vectors.ts), the one store's own (ONE_STORE_VECTORS,
 * one-store-index.ts), or none, and then the facts are embedded at call start.
 *
 * @module memory/recall/recall-index
 */
import type { FactVectorStore } from '../ports/fact-vector-store.js';
import { createOneStoreIndex, oneStoreVectorsOn } from './one-store-index.js';
import {
  factSearchEmbedder,
  type NearestItems,
  type RecallItem,
  type RetrievalEmbedder,
  type SemanticIndexOptions,
} from './semantic-recall.js';
import { smallTalkGate } from './small-talk-gate.js';
import type { RecallFact, RecallSnapshot, RecallStore } from './session-recall.js';
import {
  createStoredVectors,
  factItems,
  recallVectorIndexEnabled,
  type VectorRecallStore,
} from './stored-fact-vectors.js';

/** Where a call's vectors come from; tests give their own. */
export interface RecallIndexDeps {
  userId: string;
  /** RECALL_VECTOR_INDEX=on (needs semantic; env when not given), and the model of stored vectors. */
  vectorIndex?: boolean;
  embeddingModel?: Promise<string>;
  /** The one store's own vectors (ONE_STORE_VECTORS). */
  factVectors?: FactVectorStore;
}

/** What a call's semantic index is built from, whichever store the vectors are in. */
export interface RecallIndex {
  store: RecallStore;
  /** The model these vectors were made with; undefined: semantic-recall.ts's own. */
  embed?: RetrievalEmbedder;
  items: (facts: RecallFact[], userName?: string) => RecallItem[];
  nearest?: NearestItems;
  /** The snapshot plus the facts `nearest` found. */
  pool: (snapshot: RecallSnapshot) => RecallSnapshot;
  /** How the index keeps new vectors and tells small talk apart (ONE_STORE_VECTORS). */
  options?: SemanticIndexOptions;
  /** Facts about one person when the turn matched by meaning; undefined: the turn's own cap. */
  perEntity?: number;
}

export function recallIndexFor(
  store: VectorRecallStore,
  deps: RecallIndexDeps,
  semanticOn: boolean
): RecallIndex {
  const vectors =
    semanticOn && oneStoreVectorsOn() ? (deps.factVectors ?? store.factVectors?.()) : undefined;
  if (vectors) {
    const whole = createOneStoreIndex(store, vectors, deps.userId, deps.embeddingModel);
    return {
      store: whole.store,
      items: whole.items,
      embed: factSearchEmbedder,
      options: { onEmbedded: (made) => void whole.keep(made), smallTalk: smallTalkGate },
      perEntity: Infinity,
      pool: (snapshot) => snapshot,
    };
  }
  const stored =
    semanticOn && (deps.vectorIndex ?? recallVectorIndexEnabled())
      ? createStoredVectors(store, deps.userId, deps.embeddingModel)
      : undefined;
  return {
    store: stored?.store ?? store,
    items: (facts, userName) => factItems(facts, userName, stored),
    nearest: stored?.nearest,
    pool: stored?.pool ?? ((snapshot) => snapshot),
  };
}
