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
  getTransformers: vi.fn(async () => ({
    AutoTokenizer: {
      from_pretrained: vi.fn(async () => (queries: string[], opts: { text_pair: string[] }) => ({
        queries,
        docs: opts.text_pair,
      })),
    },
    AutoModelForSequenceClassification: {
      from_pretrained: vi.fn(async () => async (inputs: { docs: string[] }) => ({
        logits: {
          dims: [inputs.docs.length, 1],
          // Raw 1-logit cross-encoder scores: +3.0 (relevant) vs -2.0 (irrelevant)
          data: new Float32Array(inputs.docs.map((d) => (d.includes('austin') ? 3.0 : -2.0))),
        },
      })),
    },
  })),
}));

describe('LocalCrossEncoder ONNX wiring', () => {
  it('initializes with AutoTokenizer + AutoModelForSequenceClassification and applies sigmoid to 1-logit outputs', async () => {
    const { installLocalOnnxRerankerAdapter } =
      await import('../../vectors/local-onnx-reranker-adapter.js');
    installLocalOnnxRerankerAdapter();
    const { LocalCrossEncoder } = await import('../cross-encoder.js');
    const encoder = new LocalCrossEncoder();
    // Concurrent initialize calls share one load
    await Promise.all([encoder.initialize(), encoder.initialize()]);
    expect(encoder.isLoaded()).toBe(true);
    const scores = await encoder.scoreBatch('where do I live?', [
      'moved to austin in spring',
      'bought coffee beans',
    ]);
    expect(scores[0]).toBeCloseTo(1 / (1 + Math.exp(-3.0)), 4);
    expect(scores[1]).toBeCloseTo(1 / (1 + Math.exp(2.0)), 4);
    expect(scores[0]!).toBeGreaterThan(0.9);
    expect(scores[1]!).toBeLessThan(0.2);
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
