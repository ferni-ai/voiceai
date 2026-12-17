import type { FlagSpec } from '../flag-spec.js';

// On: enables cellular sheaf life-coherence analysis and Poincaré ball hyperbolic concept zooming on /api/bth/:userId/{sheaf-coherence,hyperbolic-zoom}. Off: endpoints return false with byte-identical off behavior.
export const FRONTIER_SHEAF_COHERENCE = {
  default: 'off',
  owner: 'memory',
  kind: 'experiment',
  expires: '2027-05-31',
  issue: '#5487',
  context:
    'Frontier 2027 PR 1: cellular sheaf contradiction detection and hyperbolic concept-lattice geometry.',
} as const satisfies FlagSpec;
