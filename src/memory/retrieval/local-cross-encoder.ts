/**
 * Port & runtime for the local ONNX cross-encoder (L3 memory context).
 * L1 adapter (`src/memory/vectors/local-onnx-reranker-adapter.ts`) registers
 * the concrete `AutoTokenizer` + `AutoModelForSequenceClassification` loader
 * backed by `transformers-loader.ts`.
 *
 * Uses raw sequence-classification logits + sigmoid (not `TextClassificationPipeline`,
 * which rejects `{ text, text_pair }` objects and collapses 1-logit rankers via softmax to 1.0).
 *
 * @module memory/retrieval/local-cross-encoder
 */

import { createLogger } from '../../utils/safe-logger.js';
import { errorFields } from '../../utils/error-class.js';

const log = createLogger({ module: 'local-cross-encoder' });

export type CrossEncoderTokenizer = (
  text: string[],
  options: { text_pair: string[]; padding: boolean; truncation: boolean }
) => unknown;

export type CrossEncoderModel = (inputs: unknown) => Promise<{
  logits: { data: Float32Array | number[]; dims?: number[] };
}>;

export type LocalOnnxCrossEncoderLoader = (modelId: string) => Promise<{
  tokenizer: CrossEncoderTokenizer;
  model: CrossEncoderModel;
}>;

export interface LocalOnnxRerankerHandle {
  readonly modelId: string;
  score(query: string, document: string): Promise<number>;
  scoreBatch(query: string, documents: string[]): Promise<number[]>;
  unload(): void;
}

let registeredLoader: LocalOnnxCrossEncoderLoader | null = null;

/** Register the L1 transformers AutoTokenizer + AutoModelForSequenceClassification loader. */
export function registerLocalOnnxPipelineFactory(loader: LocalOnnxCrossEncoderLoader | null): void {
  registeredLoader = loader;
}

function normalizeModelId(modelPath: string): string {
  if (modelPath === 'cross-encoder/ms-marco-MiniLM-L-6-v2') {
    return 'Xenova/ms-marco-MiniLM-L-6-v2';
  }
  return modelPath;
}

function sigmoid(x: number): number {
  if (!Number.isFinite(x)) return 0.5;
  if (x >= 0) {
    const z = Math.exp(-x);
    return 1 / (1 + z);
  }
  const z = Math.exp(x);
  return z / (1 + z);
}

function logitsToScores(
  logits: { data: Float32Array | number[]; dims?: number[] },
  count: number
): number[] {
  const data = logits.data;
  const cols = logits.dims && logits.dims.length >= 2 ? logits.dims[1]! : 1;
  const scores: number[] = [];
  for (let i = 0; i < count; i++) {
    if (cols === 1) {
      scores.push(sigmoid(Number(data[i] ?? 0)));
    } else if (cols === 2) {
      // Binary relevance head: positive class is index 1
      const neg = Number(data[i * 2] ?? 0);
      const pos = Number(data[i * 2 + 1] ?? 0);
      scores.push(sigmoid(pos - neg));
    } else {
      scores.push(sigmoid(Number(data[i * cols] ?? 0)));
    }
  }
  return scores;
}

export async function createLocalOnnxReranker(
  modelPath: string,
  loader?: LocalOnnxCrossEncoderLoader
): Promise<LocalOnnxRerankerHandle> {
  const load = loader ?? registeredLoader;
  if (!load) {
    throw new Error('Local ONNX cross-encoder loader not registered');
  }
  const modelId = normalizeModelId(modelPath);
  let loaded: { tokenizer: CrossEncoderTokenizer; model: CrossEncoderModel } | null =
    await load(modelId);

  log.info({ modelId }, 'Local ONNX cross-encoder initialized');

  const scoreBatch = async (query: string, documents: string[]): Promise<number[]> => {
    if (!loaded) throw new Error('Local ONNX cross-encoder unloaded');
    if (documents.length === 0) return [];
    try {
      const queries = documents.map(() => query);
      const docs = documents.map((doc) => doc.slice(0, 1000));
      const inputs = loaded.tokenizer(queries, {
        text_pair: docs,
        padding: true,
        truncation: true,
      });
      const out = await loaded.model(inputs);
      return logitsToScores(out.logits, documents.length);
    } catch (error) {
      log.warn({ modelId, ...errorFields(error) }, 'Local ONNX cross-encoder scoring failed');
      throw error;
    }
  };

  return {
    modelId,
    async score(query: string, document: string): Promise<number> {
      const scores = await scoreBatch(query, [document]);
      return scores[0] ?? 0.5;
    },
    scoreBatch,
    unload(): void {
      loaded = null;
    },
  };
}
