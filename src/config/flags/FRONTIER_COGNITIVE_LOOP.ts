import type { FlagSpec } from '../flag-spec.js';

// On: enables per-user Firestore cognitive state under bogle_users/{uid}/frontier_cognitive/state plus live turn coaching directive and overnight consolidation endpoints on /api/agents/cognitive-loop/*. Off: endpoints return false with byte-identical off behavior.
export const FRONTIER_COGNITIVE_LOOP = {
  default: 'off',
  owner: 'intelligence',
  kind: 'experiment',
  expires: '2027-05-31',
  issue: '#5487',
  context:
    'Frontier 2027 PR 6: per-user Firestore cognitive state, live turn coaching directive builder, and overnight consolidation loop.',
} as const satisfies FlagSpec;
