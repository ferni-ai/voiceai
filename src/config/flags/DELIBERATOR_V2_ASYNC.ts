import type { FlagSpec } from '../flag-spec.js';

// on: async System-2 Deliberator v2 with read-only ontology/context lookup hooks, no 80-token/3-turn cap, and <=120-token System2InsightEnvelope injection (agents/personas/deliberation.ts). Off: legacy Deliberator unchanged.
export const DELIBERATOR_V2_ASYNC = {
  default: 'off',
  owner: 'voice',
  kind: 'experiment',
  expires: '2027-03-10',
  issue: '#4920',
  context:
    'Keep if async System-2 Deliberator v2 lifts thought depth with bounded <=120-token provenance envelopes; else delete.',
} as const satisfies FlagSpec;
