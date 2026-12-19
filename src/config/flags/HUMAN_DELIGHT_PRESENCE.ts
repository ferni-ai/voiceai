import type { FlagSpec } from '../flag-spec.js';

// on: Enables persona-unique delight quirks, running-detail callbacks, and VAP backchannel valley shield. Read in agents/multi-agent/human-delight-engine.ts.
export const HUMAN_DELIGHT_PRESENCE = {
  default: 'off',
  owner: 'voice',
  kind: 'kill-switch',
} as const satisfies FlagSpec;
