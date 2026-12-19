import type { FlagSpec } from '../flag-spec.js';

// On: enables POST /wearables/horizon0/vocal-biomarkers for time-domain PCM vocal biomarker extraction (F0, jitter, shimmer, HNR, pause ratio). Off: returns false with byte-identical off behavior.
export const HORIZON0_VOCAL_BIOMARKERS = {
  default: 'off',
  owner: 'intelligence',
  kind: 'experiment',
  expires: '2027-06-01',
  issue: '#5487',
  context:
    'Horizon-Zero H1: Pure DSP vocal biomarker extractor computing autocorrelation F0, micro-jitter, shimmer, Boersma HNR, and pause ratio directly from normalized PCM frames (non-diagnostic acoustic wellness signal).',
} as const satisfies FlagSpec;
