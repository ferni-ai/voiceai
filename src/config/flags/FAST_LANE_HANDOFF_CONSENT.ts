import type { FlagSpec } from '../flag-spec.js';

// on: a turn where the handoff gate reads the caller's consent (they ask for a teammate or say yes to Ferni's offer of one; tools/handoff/handoff-consent.ts) goes to the main model with its tools, never the fast lane. Read in agents/model-provider/fast-lane.ts; the reader is passed in by the session setup.
export const FAST_LANE_HANDOFF_CONSENT = {
  default: 'off',
  owner: 'voice',
  kind: 'experiment',
  expires: '2027-03-31',
  issue: 'https://github.com/ferni-ai/voiceai/issues/4466',
} as const satisfies FlagSpec;
