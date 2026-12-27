/**
 * Embeddings for search: a stored memory and a question about it are
 * embedded differently (Vertex task types), which separates real matches from
 * noise (session recall, measured 2026-10-10).
 *
 * @module memory/vectors/retrieval-embeddings
 */

import { getEmbeddingProvider, VertexAIEmbeddings } from './embeddings.js';

/** The one store's search model, and the size its vectors are asked for (ONE_STORE_VECTORS). */
const FACT_SEARCH_MODEL = 'gemini-embedding-001';
const FACT_SEARCH_DIMENSIONS = 768;
/** This model takes one text a request: this many run at once, well under the minute's quota. */
const FACT_SEARCH_PARALLEL = 8;

/** A stored memory, or a question looking for one. */
export type RetrievalRole = 'document' | 'query';

/**
 * Embed for retrieval with the default provider, telling Vertex which side of
 * the search each text is on. Other providers have no task types.
 */
export async function embedForRetrieval(texts: string[], role: RetrievalRole): Promise<number[][]> {
  const provider = getEmbeddingProvider();
  if (provider instanceof VertexAIEmbeddings) {
    return provider.embedBatch(texts, role === 'query' ? 'RETRIEVAL_QUERY' : 'RETRIEVAL_DOCUMENT');
  }
  return provider.embedBatch(texts);
}

/** The model embedForRetrieval uses, stored with each vector so one from another model is never compared. */
export function retrievalModel(): string {
  return getEmbeddingProvider().model;
}

let factSearch: { from: VertexAIEmbeddings; provider: VertexAIEmbeddings } | undefined;

/** The default Vertex provider's twin on the one store's model; undefined without Vertex. */
function factSearchProvider(): VertexAIEmbeddings | undefined {
  const from = getEmbeddingProvider();
  if (!(from instanceof VertexAIEmbeddings)) return undefined;
  if (factSearch?.from !== from) {
    const { projectId, location, accessToken } = from;
    const model = FACT_SEARCH_MODEL;
    const dimensions = FACT_SEARCH_DIMENSIONS;
    const provider = new VertexAIEmbeddings({ model, dimensions, projectId, location, accessToken }); // prettier-ignore
    factSearch = { from, provider };
  }
  return factSearch.provider;
}

/** embedForRetrieval on the one store's model; the default provider where Vertex isn't set up. */
export async function embedForFactSearch(
  texts: string[],
  role: RetrievalRole
): Promise<number[][]> {
  const provider = factSearchProvider();
  if (!provider) return embedForRetrieval(texts, role);
  const task = role === 'query' ? 'RETRIEVAL_QUERY' : 'RETRIEVAL_DOCUMENT';
  const out: number[][] = new Array<number[]>(texts.length);
  let next = 0;
  const work = async (): Promise<void> => {
    for (let i = next++; i < texts.length; i = next++)
      [out[i]] = await provider.embedBatch([texts[i]], task);
  };
  await Promise.all(Array.from({ length: FACT_SEARCH_PARALLEL }, work));
  return out;
}

/** The model and size embedForFactSearch uses, stored with each vector. */
export function factSearchModel(): string {
  const provider = factSearchProvider();
  return provider ? `${provider.model}:${provider.dimensions}` : retrievalModel();
}
