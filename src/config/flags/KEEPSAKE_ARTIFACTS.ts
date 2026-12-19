import type { FlagSpec } from '../flag-spec.js';

// on: generates post-call "What shifted today" keepsake cards and monthly "Who you're becoming" narrative letters grounded in real wins and filtered against forgotten topics. Read in services/coaching/keepsake-artifacts.ts.
export const KEEPSAKE_ARTIFACTS = {
  default: 'off',
  owner: 'intelligence',
  kind: 'kill-switch',
} as const satisfies FlagSpec;
