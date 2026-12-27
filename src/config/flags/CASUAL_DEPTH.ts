import type { FlagSpec } from '../flag-spec.js';

// on: a casual turn is answered by the main model, with a short note asking for a real take. Read in agents/model-provider/fast-lane.ts.
export const CASUAL_DEPTH = {
  default: 'off',
  owner: 'voice',
  kind: 'experiment',
  expires: '2027-06-15',
  issue: '#6321',
} as const satisfies FlagSpec;
