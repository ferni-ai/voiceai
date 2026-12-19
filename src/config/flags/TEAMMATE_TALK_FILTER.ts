import type { FlagSpec } from '../flag-spec.js';

// on: talk to a teammate is not stored as the caller's life (utils/teammate-talk.ts, #1507)
export const TEAMMATE_TALK_FILTER = {
  default: 'off',
  owner: 'memory',
  kind: 'experiment',
  expires: '2027-05-31',
  issue: '#3995',
  context: 'Retained while cross-persona teammate note filtering and ontology recall stabilize.',
} as const satisfies FlagSpec;
