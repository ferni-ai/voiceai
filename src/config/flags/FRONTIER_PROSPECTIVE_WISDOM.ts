import type { FlagSpec } from '../flag-spec.js';

// On: enables damped multi-hop hypergraph spreading activation, prospective memory triggers, and 30/90/365-day decision-to-lesson wisdom surfacing on /api/frontier/wisdom/{spread,prospective}. Off: endpoints return false with byte-identical off behavior.
export const FRONTIER_PROSPECTIVE_WISDOM = {
  default: 'off',
  owner: 'memory',
  kind: 'experiment',
  expires: '2027-05-31',
  issue: '#5487',
  context:
    'Frontier 2027 PR 4: hypergraph spreading activation, prospective memory triggers, and longitudinal decision-to-lesson wisdom loop.',
} as const satisfies FlagSpec;
