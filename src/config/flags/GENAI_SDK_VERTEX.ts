import type { FlagSpec } from '../flag-spec.js';

// llm-utils and the voice journal transcriber build their Vertex client on @google/genai instead of @google-cloud/vertexai (genai-vertex-client.ts)
export const GENAI_SDK_VERTEX = {
  default: 'off',
  owner: 'platform',
  kind: 'experiment',
  expires: '2027-03-31',
  issue: '#6346',
  context:
    'On in dev, then prod, once replies and transcripts match the old SDK; then the old SDK and this flag go.',
} as const satisfies FlagSpec;
