import type { FlagSpec } from '../flag-spec.js';

// On: enables Persistent Homology H1 life-cycle detection and Adaptive Conformal Inference (ACI) endpoints under /wearables/post-frontier/*. Off: endpoints return false with byte-identical off behavior.
export const POST_FRONTIER_TDA_CONFORMAL = {
  default: 'off',
  owner: 'intelligence',
  kind: 'experiment',
  expires: '2027-06-01',
  issue: '#5487',
  context:
    'Post-Frontier P2: exact Z2 Vietoris-Rips H1 life-cycle detector and Gibbs & Candes Adaptive Conformal Inference uncertainty calibration.',
} as const satisfies FlagSpec;
