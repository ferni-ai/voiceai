/**
 * L1 adapter wiring `src/utils/transformers-loader.ts` into the L3
 * `LocalCrossEncoder` port without violating L3 -> L1 architecture boundaries.
 *
 * Uses `AutoTokenizer` + `AutoModelForSequenceClassification` directly so
 * query/document pairs pass via `{ text_pair }` and raw logits are scored via sigmoid.
 *
 * @module memory/vectors/local-onnx-reranker-adapter
 */

import { getTransformers } from '../../utils/transformers-loader.js';
import {
  registerLocalOnnxPipelineFactory,
  type CrossEncoderModel,
  type CrossEncoderTokenizer,
} from '../retrieval/local-cross-encoder.js';

interface SequenceClassificationTransformers {
  AutoTokenizer: { from_pretrained: (id: string) => Promise<CrossEncoderTokenizer> };
  AutoModelForSequenceClassification: {
    from_pretrained: (id: string, opts?: Record<string, unknown>) => Promise<CrossEncoderModel>;
  };
}

let installed = false;

export function installLocalOnnxRerankerAdapter(): void {
  if (installed) return;
  installed = true;
  registerLocalOnnxPipelineFactory(async (modelId) => {
    const tf = (await getTransformers()) as Partial<SequenceClassificationTransformers>;
    if (!tf.AutoTokenizer || !tf.AutoModelForSequenceClassification) {
      throw new Error(
        'Transformers module missing AutoTokenizer or AutoModelForSequenceClassification'
      );
    }
    const [tokenizer, model] = await Promise.all([
      tf.AutoTokenizer.from_pretrained(modelId),
      tf.AutoModelForSequenceClassification.from_pretrained(modelId, { device: 'cpu' }),
    ]);
    return { tokenizer, model };
  });
}
