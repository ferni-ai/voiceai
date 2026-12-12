/**
 * L1 adapter wiring `src/utils/transformers-loader.ts` into the L3
 * `LocalCrossEncoder` port without violating L3 -> L1 architecture boundaries.
 *
 * @module memory/vectors/local-onnx-reranker-adapter
 */

import { createPipeline } from '../../utils/transformers-loader.js';
import { registerLocalOnnxPipelineFactory } from '../retrieval/local-cross-encoder.js';

let installed = false;

export function installLocalOnnxRerankerAdapter(): void {
  if (installed) return;
  installed = true;
  registerLocalOnnxPipelineFactory((task, modelId, opts) => createPipeline(task, modelId, opts));
}
