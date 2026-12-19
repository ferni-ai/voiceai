import type { FlagSpec } from '../flag-spec.js';

// on: compares a caller's first 4s acoustic read against their anonymized 30-day numeric vocal baseline to gently adapt opening vocal warmth and pace. Read in intelligence/voice-biomarkers/longitudinal-baseline.ts.
export const LONGITUDINAL_ACOUSTIC_MEMORY = {
  default: 'off',
  owner: 'voice',
  kind: 'kill-switch',
} as const satisfies FlagSpec;
