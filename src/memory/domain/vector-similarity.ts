/**
 * Cosine similarity of two embedding vectors: the one copy for the memory code and its callers.
 * Pure, no imports, so domain rules and use-cases can call it without loading the native
 * accelerator (`vectors/rust-accelerator/similarity.ts` re-exports it for the older imports).
 *
 * @module memory/domain/vector-similarity
 */

/**
 * Cosine similarity in [-1, 1]. Returns 0 for vectors of different or zero length, a zero
 * vector, or a NaN or infinite value anywhere, so a bad vector never wins a ranking.
 */
export function cosineSimilarity(a: ArrayLike<number>, b: ArrayLike<number>): number {
  if (a.length !== b.length || a.length === 0) return 0;

  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }

  const denominator = Math.sqrt(normA) * Math.sqrt(normB);
  if (denominator === 0) return 0;
  const similarity = dot / denominator;
  return Number.isFinite(similarity) ? similarity : 0;
}
