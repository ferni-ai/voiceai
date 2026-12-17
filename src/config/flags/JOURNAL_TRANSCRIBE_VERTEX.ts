import type { FlagSpec } from '../flag-spec.js';

// voice journal speech-to-text through Gemini on Vertex when Deepgram and Whisper have no key
export const JOURNAL_TRANSCRIBE_VERTEX = {
  default: 'off',
  owner: 'memory',
  kind: 'experiment',
  expires: '2027-05-31',
  issue: '#4639',
  context:
    'Extended ahead of the 2027-01-15 flag-expiry lock while memory subsystem consolidates into the frontier ontology.',
} as const satisfies FlagSpec;
