/**
 * Regression tests for memory/retrieval/privacy fixes:
 * - LocalCrossEncoder ONNX wiring via transformers-loader
 * - VertexAIEmbeddings model-matched dimensions & explicit outputDimensionality
 * - ConversationalMemoryEngine session isolation and quote reset
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { VertexAIEmbeddings } from '../../vectors/embeddings.js';
import {
  getConversationalMemory,
  resetConversationalMemory,
} from '../../../conversation/conversational-memory/index.js';

vi.mock('../../../utils/transformers-loader.js', () => ({
  createPipeline: vi.fn(
    async () => async (pairs: Array<{ text: string; text_pair: string }>) =>
      pairs.map((p) => ({ score: p.text_pair.includes('austin') ? 0.92 : 0.15 }))
  ),
}));

describe('LocalCrossEncoder ONNX wiring', () => {
  it('initializes and scores batches through the L1 adapter', async () => {
    const { installLocalOnnxRerankerAdapter } =
      await import('../../vectors/local-onnx-reranker-adapter.js');
    installLocalOnnxRerankerAdapter();
    const { LocalCrossEncoder } = await import('../cross-encoder.js');
    const encoder = new LocalCrossEncoder();
    await encoder.initialize();
    expect(encoder.isLoaded()).toBe(true);
    const scores = await encoder.scoreBatch('where do I live?', [
      'moved to austin in spring',
      'bought coffee beans',
    ]);
    expect(scores).toEqual([0.92, 0.15]);
    await encoder.unload();
    expect(encoder.isLoaded()).toBe(false);
  });
});

describe('VertexAIEmbeddings dimensions & outputDimensionality', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('matches default dimensions to model and sends outputDimensionality when explicitly configured', async () => {
    const native = new VertexAIEmbeddings({
      projectId: 'p',
      accessToken: 't',
      model: 'gemini-embedding-001',
    });
    expect(native.dimensions).toBe(3072);

    const mrl = new VertexAIEmbeddings({
      projectId: 'p',
      accessToken: 't',
      model: 'gemini-embedding-001',
      dimensions: 768,
    });
    expect(mrl.dimensions).toBe(768);

    const bodies: Array<Record<string, unknown>> = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init: { body: string }) => {
        bodies.push(JSON.parse(init.body) as Record<string, unknown>);
        return {
          ok: true,
          status: 200,
          json: async () => ({ predictions: [{ embeddings: { values: [0.1, 0.2] } }] }),
        };
      })
    );

    await mrl.embedBatch(['hello']);
    expect(bodies[0].parameters).toEqual({ autoTruncate: true, outputDimensionality: 768 });
  });
});

describe('ConversationalMemoryEngine session isolation', () => {
  it('isolates scoped sessions and clears quotedMemory on reset', () => {
    const a = getConversationalMemory('sess-a');
    const b = getConversationalMemory('sess-b');
    expect(a).not.toBe(b);
    a.importQuotedMemories([
      {
        id: 'q1',
        exactWords: 'I love sailing on weekends',
        context: 'hobbies',
        emotionalWeight: 0.7,
        timestamp: Date.now(),
        referenceCount: 0,
      } as unknown as Parameters<typeof a.importQuotedMemories>[0][number],
    ]);
    expect(a.getQuotedMemories()).toHaveLength(1);
    expect(b.getQuotedMemories()).toHaveLength(0);
    a.reset();
    expect(a.getQuotedMemories()).toHaveLength(0);
    resetConversationalMemory('sess-a');
    resetConversationalMemory('sess-b');
  });
});
