import type { FlagSpec } from '../flag-spec.js';

// on: "forget that" deletes the facts (and their copies) instead of hiding them (memory/recall/forget-delete.ts)
export const FORGET_DELETES = {
  default: 'off',
  owner: 'memory',
  kind: 'experiment',
  expires: '2027-05-31',
  issue: '#3995',
  context:
    'Retained while forget-reaches-every-reader completes across open loops, teammate notes, and ontology stores.',
} as const satisfies FlagSpec;
