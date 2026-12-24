/** The one store's search model (ONE_STORE_VECTORS). Only the network is fake. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LocalEmbeddings, setEmbeddingProvider, VertexAIEmbeddings } from '../embeddings.js';
import { embedForFactSearch, factSearchModel } from '../retrieval-embeddings.js';

function fakeVertex() {
  const asked: Array<{ url: string; body: { instances: unknown[]; parameters: unknown } }> = [];
  let running = 0;
  let most = 0;
  vi.stubGlobal('fetch', async (url: string, init: { body: string }) => {
    const body = JSON.parse(init.body) as (typeof asked)[number]['body'];
    asked.push({ url, body });
    most = Math.max(most, ++running);
    await new Promise((r) => {
      setTimeout(r, 1);
    });
    running--;
    const [{ content }] = body.instances as Array<{ content: string }>;
    const predictions = [{ embeddings: { values: [Number(content.split(' ')[1]), 1] } }];
    return { ok: true, status: 200, json: async () => ({ predictions }) };
  });
  setEmbeddingProvider(
    new VertexAIEmbeddings({ model: 'text-embedding-005', projectId: 'p', accessToken: 't' })
  );
  return { asked, most: () => most };
}

afterEach(() => {
  vi.unstubAllGlobals();
  setEmbeddingProvider(null);
});

describe('embedForFactSearch', () => {
  it('asks the search model for 768 numbers, one text a request, and keeps the order', async () => {
    const { asked, most } = fakeVertex();
    const texts = Array.from({ length: 30 }, (_, i) => `fact ${i}`);
    const vectors = await embedForFactSearch(texts, 'document');
    expect(vectors.map(([n]) => n)).toEqual(texts.map((_, i) => i));
    expect(asked).toHaveLength(30);
    expect(asked[0].url).toContain('gemini-embedding-001:predict');
    expect(asked[0].body).toMatchObject({
      instances: [{ task_type: 'RETRIEVAL_DOCUMENT' }],
      parameters: { outputDimensionality: 768 },
    });
    expect(most()).toBeLessThanOrEqual(8);
    expect(factSearchModel()).toBe('gemini-embedding-001:768');
  });

  it('uses the default provider where Vertex is not set up', async () => {
    const local = new LocalEmbeddings();
    setEmbeddingProvider(local);
    expect(factSearchModel()).toBe(local.model);
    expect(await embedForFactSearch(['fact 1'], 'query')).toHaveLength(1);
  });
});
