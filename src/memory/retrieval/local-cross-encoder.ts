/**
 * Port & runtime for the local ONNX cross-encoder (L3 memory context).
 * L1 adapter (`src/memory/vectors/local-onnx-reranker-adapter.ts`) registers
 * the concrete `createPipeline` implementation from `transformers-loader.ts`.
 *
 * @module memory/retrieval/local-cross-encoder
 */

import { createLogger } from '../../utils/safe-logger.js';
import { errorFields } from '../../utils/error-class.js';

const log = createLogger({ module: 'local-cross-encoder' });

type PairClassifier = (
  inputs: Array<{ text: string; text_pair: string }>
) => Promise<Array<{ score?: number } | Array<{ score?: number }>>>;

export type LocalOnnxPipelineFactory = (
  task: string,
  modelId: string,
  opts?: Record<string, unknown>
) => Promise<unknown>;

export interface LocalOnnxRerankerHandle {
  readonly modelId: string;
  score(query: string, document: string): Promise<number>;
  scoreBatch(query: string, documents: string[]): Promise<number[]>;
  unload(): void;
}

let registeredFactory: LocalOnnxPipelineFactory | null = null;

/** Register the L1 transformers pipeline factory (called from startup/L1 adapter). */
export function registerLocalOnnxPipelineFactory(factory: LocalOnnxPipelineFactory | null): void {
  registeredFactory = factory;
}

function normalizeModelId(modelPath: string): string {
  if (modelPath === 'cross-encoder/ms-marco-MiniLM-L-6-v2') {
    return 'Xenova/ms-marco-MiniLM-L-6-v2';
  }
  return modelPath;
}

function extractScore(entry: { score?: number } | Array<{ score?: number }> | undefined): number {
  const raw = Array.isArray(entry) ? entry[0]?.score : entry?.score;
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return 0.5;
  return Math.max(0, Math.min(1, raw));
}

export async function createLocalOnnxReranker(
  modelPath: string,
  factory?: LocalOnnxPipelineFactory
): Promise<LocalOnnxRerankerHandle> {
  const createPipeline = factory ?? registeredFactory;
  if (!createPipeline) {
    throw new Error('Local ONNX cross-encoder factory not registered');
  }
  const modelId = normalizeModelId(modelPath);
  let classifier: PairClassifier | null = (await createPipeline('text-classification', modelId, {
    device: 'cpu',
  })) as PairClassifier;

  log.info({ modelId }, 'Local ONNX cross-encoder initialized');

  const scoreBatch = async (query: string, documents: string[]): Promise<number[]> => {
    if (!classifier) throw new Error('Local ONNX cross-encoder unloaded');
    if (documents.length === 0) return [];
    try {
      const pairs = documents.map((doc) => ({ text: query, text_pair: doc.slice(0, 1000) }));
      const raw = await classifier(pairs);
      return documents.map((_, i) => extractScore(raw[i]));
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
      classifier = null;
    },
  };
}
