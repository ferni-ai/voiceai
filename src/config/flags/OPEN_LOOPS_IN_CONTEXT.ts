import type { FlagSpec } from '../flag-spec.js';

// on: open loops and Ferni's own promises join a call's recall note, once a call (agents/multi-agent/open-loops-recall.ts)
export const OPEN_LOOPS_IN_CONTEXT = {
  default: 'off',
  owner: 'memory',
  kind: 'experiment',
  expires: '2027-05-31',
  issue: '#3995',
  context: 'Retained while open-loop forget closure and ontology episode follow-ups complete.',
} as const satisfies FlagSpec;
