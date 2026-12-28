/**
 * Search vectors for the one fact store, one small document per sentence
 * (adapters/firestore/fact-vector-store.ts). Never the sentence itself: its hash is the id.
 *
 * @module memory/ports/fact-vector-store
 */
export interface StoredFactVector {
  /** Hash of the exact sentence that was embedded. */
  id: string;
  /** The embedding model: vectors of two models are never compared. */
  model: string;
  vector: Int8Array;
}

export interface FactVectorStore {
  load(userId: string): Promise<StoredFactVector[]>;
  /** Saves nothing for a person who was erased. */
  save(userId: string, vectors: readonly StoredFactVector[]): Promise<void>;
  remove(userId: string, ids: readonly string[]): Promise<void>;
}
