import type { FlagSpec } from '../flag-spec.js';

// On: enables POST /api/bth/:userId/fci-confounder for Fast Causal Inference (FCI/PAG) latent-confounder discovery and active micro-experiment design. Off: returns false with byte-identical off behavior.
export const BEYOND2030_FCI_CONFOUNDER = {
  default: 'off',
  owner: 'intelligence',
  kind: 'experiment',
  expires: '2027-06-01',
  issue: '#5487',
  context:
    'Beyond-2030 B2: Fast Causal Inference (FCI) Partial Ancestral Graph discovery detecting latent confounders via bidirected edges and generating 4-day randomized micro-experiments.',
} as const satisfies FlagSpec;
