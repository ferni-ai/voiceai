import type { FlagSpec } from '../flag-spec.js';

// On: enables library-and-route Post-Frontier P3 HTTP endpoints (Ulysses contract evaluator, Level-k Theory of Mind, ZPD scaffolding scorer) under /api/frontier/post-frontier/* (no live call-loop caller wired yet). Off: returns false with byte-identical off behavior.
export const POST_FRONTIER_TOM_ULYSSES = {
  default: 'off',
  owner: 'intelligence',
  kind: 'experiment',
  expires: '2027-06-01',
  issue: '#5487',
  context:
    'Post-Frontier P3 (library and routes only; no live call-loop activation yet): hyperbolic-discounting Ulysses evaluator, recursive Level-k Theory of Mind scorer, and ZPD scaffolding classifier.',
} as const satisfies FlagSpec;
