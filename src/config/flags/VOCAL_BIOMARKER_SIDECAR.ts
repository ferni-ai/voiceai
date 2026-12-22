import type { FlagSpec } from '../flag-spec.js';

// on: enables the non-blocking 5-15s vocal biomarker sidecar (src/intelligence/voice-biomarkers/) emitting privacy-scoped caller-relative deltas (mentalStrain, distress, stress, exhaustion, sleepPropensity, lowSelfEsteem, prosodyTextDivergence) against the caller's own 30-day rolling vocal baseline with zero clinical diagnoses and zero raw audio persistence. off: sidecar is inert and background turn context stays byte-identical.
export const VOCAL_BIOMARKER_SIDECAR = {
  default: 'off',
  owner: 'voice',
  kind: 'experiment',
  expires: '2027-03-09',
  issue: 'https://github.com/ferni-ai/voiceai/issues/3603',
  context:
    'validate 5-15s sliding window caller-relative vocal biomarker deltas and 30-day rolling baseline stability',
} as const satisfies FlagSpec;
