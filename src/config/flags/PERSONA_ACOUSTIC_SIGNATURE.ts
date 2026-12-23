import type { FlagSpec } from '../flag-spec.js';

// on: Per-persona acoustic signatures (Tartter smile-EQ, porch warmth shelf, distinct turn-gap rhythm, and Provine laughter/sigh/gasp reflexes). Read in agents/multi-agent/persona-acoustic-signature.ts.
export const PERSONA_ACOUSTIC_SIGNATURE = {
  default: 'off',
  owner: 'voice',
  kind: 'kill-switch',
} as const satisfies FlagSpec;
