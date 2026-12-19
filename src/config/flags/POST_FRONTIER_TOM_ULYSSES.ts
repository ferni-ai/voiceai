import type { FlagSpec } from '../flag-spec.js';

// On: enables Post-Frontier P3 endpoints (Ulysses contracts, Level-k Theory of Mind, ZPD dynamic scaffolding) under /api/frontier/post-frontier/*. Off: endpoints return false with byte-identical off behavior.
export const POST_FRONTIER_TOM_ULYSSES = {
  default: 'off',
  owner: 'intelligence',
  kind: 'experiment',
  expires: '2027-06-30',
  issue: '#5487',
  context:
    'Post-Frontier P3: intra-personal hyperbolic-discounting Ulysses contracts, recursive Level-k Theory of Mind equilibrium analysis, and ZPD dynamic fading scaffolding.',
} as const satisfies FlagSpec;
