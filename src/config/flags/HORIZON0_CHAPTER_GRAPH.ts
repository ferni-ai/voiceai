import type { FlagSpec } from '../flag-spec.js';

// On: enables POST /spotify/horizon0/chapter-graph for multi-decade autobiographical chapter segmentation and recurring script detection. Off: returns false with byte-identical off behavior.
export const HORIZON0_CHAPTER_GRAPH = {
  default: 'off',
  owner: 'intelligence',
  kind: 'experiment',
  expires: '2027-06-01',
  issue: '#5487',
  context:
    'Horizon-Zero H7: Multi-decade autobiographical chapter graph detecting narrative turning points, multi-year recurring scripts, and structured past-self anchor IDs.',
} as const satisfies FlagSpec;
